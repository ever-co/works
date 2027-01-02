import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import { inboxAnswerStartedRunId, type InboxWithdrawnAnswer } from '@ever-works/contracts';
import { InboxItemRepository } from '../database/repositories/inbox-item.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { RunSteeringService } from '../agents/run-steering.service';
import { AgentApprovalsService } from '../agent-approvals/agent-approvals.service';
import { AgentEscalationService } from '../agents/agent-escalation.service';
import {
    DomainEventPublisher,
    recordAfterWrite,
} from '../domain-events/domain-event-publisher.service';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import type { InboxItem } from '../entities/inbox-item.entity';
import { INBOX_TASK_THREAD, type InboxTaskThread } from './inbox-task-thread.port';
import { holdsUndoableAnswer, readUndoStates } from './inbox-undo-state';
import { toInboxItemDto, type InboxUndoOutcome, type InboxUndoRefusalReason } from './inbox.types';

/** The fields a withdrawn answer changes, as its event names them. */
const WITHDRAWN_FIELDS = ['status', 'answeredAt', 'answerText', 'answerOptionId'];

const REFUSALS: Record<InboxUndoRefusalReason, string> = {
    window: 'The 10 minutes to take this answer back have passed.',
    acted: 'The agent already acted on this answer. Undo cannot unsend or unspend.',
    'not-undoable': 'There is no answer of yours to take back here.',
};

/**
 * My Decisions — take back an answer (AW-03 FR-37 to FR-42).
 *
 * Undo is offered for ten minutes, and only while nothing acted on the answer:
 * a run the answer started must not have begun. The order below is what keeps
 * that true under a race:
 *
 *  1. the started run is cancelled by a compare-and-set that only wins while
 *     the run waits. Lost = the run began, and nothing else is touched;
 *  2. the item opens again and the answer moves to `withdrawnAnswers`, by one
 *     compare-and-set. Lost = a second click, which changes nothing;
 *  3. the escalation or the approval behind it opens again, and the run that
 *     asked waits again. If that fails the answer is put back, so the item
 *     never asks a question its record calls settled.
 *
 * The Task's thread is told last, best-effort: it names the decision and never
 * repeats the answer.
 */
@Injectable()
export class InboxAnswerUndoService {
    private readonly logger = new Logger(InboxAnswerUndoService.name);

    constructor(
        private readonly items: InboxItemRepository,
        private readonly runs: AgentRunRepository,
        @Optional() private readonly steering?: RunSteeringService,
        @Optional() private readonly approvals?: AgentApprovalsService,
        @Optional() private readonly escalations?: AgentEscalationService,
        @Optional() private readonly domainEvents?: DomainEventPublisher,
        @Optional() @Inject(INBOX_TASK_THREAD) private readonly thread?: InboxTaskThread,
        @Optional() private readonly activityLog?: ActivityLogService,
    ) {}

    async undo(userId: string, id: string): Promise<InboxUndoOutcome> {
        const row = await this.items.findOwned(id, userId);
        if (!row) throw new NotFoundException(`Inbox item ${id} not found.`);
        if (wasTakenBack(row)) return this.alreadyOpen(row);
        await this.assertUndoable(row);

        const runCancelled = await this.stopStartedRun(row, userId);
        const won = await this.items.withdrawAnswer(row, withdrawnAnswerOf(row, userId));
        if (!won) return this.afterLostRace(id, userId);

        await this.reopenBehind(row, userId);
        await this.recordWithdrawal(row);
        await this.logWithdrawal(row, userId);
        await this.tellTaskThread(row);

        const fresh = await this.items.findOwned(id, userId);
        if (!fresh) throw new NotFoundException(`Inbox item ${id} not found.`);
        this.logger.log(`Inbox item ${id}: answer taken back by user ${userId}.`);
        return { item: toInboxItemDto(fresh), runCancelled, alreadyOpen: false };
    }

    private alreadyOpen(row: InboxItem): InboxUndoOutcome {
        return { item: toInboxItemDto(row), runCancelled: false, alreadyOpen: true };
    }

    private async assertUndoable(row: InboxItem): Promise<void> {
        if (!holdsUndoableAnswer(row)) throw refusal('not-undoable');
        const states = await readUndoStates(this.runs, [row]);
        const undo = states.get(row.id);
        if (!undo) throw refusal('not-undoable');
        if (undo.reason) throw refusal(undo.reason, undo.runId);
    }

    /** Stop the run this answer started. Throws when it has begun. */
    private async stopStartedRun(row: InboxItem, userId: string): Promise<boolean> {
        const runId = inboxAnswerStartedRunId(row.answerEffect);
        if (!runId) return false;
        if (!this.steering) throw refusal('acted', runId);
        const stopped = await this.steering.withdrawResume(runId, userId);
        if (stopped.began) throw refusal('acted', runId);
        return stopped.cancelled;
    }

    private async afterLostRace(id: string, userId: string): Promise<InboxUndoOutcome> {
        const winner = await this.items.findOwned(id, userId);
        if (!winner) throw new NotFoundException(`Inbox item ${id} not found.`);
        if (wasTakenBack(winner)) return this.alreadyOpen(winner);
        throw refusal('not-undoable');
    }

    private async reopenBehind(row: InboxItem, userId: string): Promise<void> {
        try {
            await this.reopenRecord(row, userId);
            if (row.answerEffect?.parkedRun && row.agentRunId) {
                await this.runs.setAwaitingInput(row.agentRunId, true);
            }
        } catch (err) {
            await this.items.restoreAnswer(row).catch((restoreErr) => {
                this.logger.warn(
                    `Inbox item ${row.id}: undo failed AND the answer could not be put back: ${restoreErr}`,
                );
            });
            throw err;
        }
    }

    private async reopenRecord(row: InboxItem, userId: string): Promise<void> {
        if (row.kind === 'approval' && row.proposalId && this.approvals) {
            await this.approvals.reopenDecision(userId, row.proposalId);
            return;
        }
        if (row.kind === 'escalation' && row.escalationId && this.escalations) {
            const reopened = await this.escalations.reopen(row.escalationId, userId);
            if (!reopened) throw refusal('not-undoable');
        }
    }

    private async recordWithdrawal(row: InboxItem): Promise<void> {
        await recordAfterWrite(
            this.domainEvents,
            (publisher, manager) =>
                publisher.changed(manager, 'inbox_item', row.id, 'inbox.item.state_changed', {
                    changedFields: WITHDRAWN_FIELDS,
                    previous: { status: 'answered' },
                }),
            (message) => this.logger.warn(message),
            `inbox.item.state_changed for ${row.id}`,
        );
    }

    /** Its own line beside the answer's, which stays. Names the decision, never the answer. */
    private async logWithdrawal(row: InboxItem, userId: string): Promise<void> {
        if (!this.activityLog) return;
        try {
            await this.activityLog.log({
                userId,
                actionType: ActivityActionType.INBOX_ANSWER_WITHDRAWN,
                action: 'inbox.answer.withdrawn',
                status: ActivityStatus.COMPLETED,
                summary: `Answer taken back: ${row.title}`.slice(0, 500),
                actorKind: 'user',
                details: {
                    inboxItemId: row.id,
                    kind: row.kind,
                    agentRunId: row.agentRunId ?? null,
                    taskId: row.taskId ?? null,
                },
            });
        } catch (err) {
            this.logger.warn(`Inbox item ${row.id}: activity log failed: ${err}`);
        }
    }

    private async tellTaskThread(row: InboxItem): Promise<void> {
        if (!this.thread) return;
        try {
            const taskId = row.taskId ?? (await this.taskOfRun(row));
            if (!taskId) return;
            await this.thread.answerWithdrawn({ userId: row.userId, taskId, question: row.title });
        } catch (err) {
            this.logger.warn(`Inbox item ${row.id}: the withdrawal was not posted: ${err}`);
        }
    }

    private async taskOfRun(row: InboxItem): Promise<string | null> {
        if (!row.agentRunId) return null;
        const run = await this.runs.findByIdAndUser(row.agentRunId, row.userId);
        return run?.taskId ?? null;
    }
}

function wasTakenBack(row: InboxItem): boolean {
    return row.status === 'open' && (row.withdrawnAnswers?.length ?? 0) > 0;
}

function withdrawnAnswerOf(row: InboxItem, userId: string): InboxWithdrawnAnswer {
    const answeredAt = row.answeredAt ? new Date(row.answeredAt).toISOString() : null;
    return {
        text: row.answerText ?? null,
        optionId: row.answerOptionId ?? null,
        answeredAt,
        withdrawnAt: new Date().toISOString(),
        withdrawnByUserId: userId,
    };
}

/** `reason` is what the screen words the refusal by; the sentence is for every other caller. */
function refusal(reason: InboxUndoRefusalReason, runId: string | null = null): ConflictException {
    return new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: REFUSALS[reason],
        reason,
        runId,
    });
}
