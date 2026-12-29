import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
    HELD_TOOL_CALL_PROPOSAL_KIND,
    isHeldActionProblem,
    type HeldActionProblem,
} from '@ever-works/contracts';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { AgentActionProposalDecidedEvent } from '../agent-approvals/agent-action-proposal-decided.event';
import {
    fitsItsFingerprint,
    isHeldToolCallPayload,
    type HeldToolCallPayload,
} from '../agent-approvals/held-action';
import { HeldActionService } from '../agent-approvals/held-action.service';
import { AgentRepository } from '../database/repositories/agent.repository';
import type { AgentActionProposal } from '../entities/agent-action-proposal.entity';
import type { Agent } from '../entities/agent.entity';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { INBOX_PRODUCER, type InboxProducer } from '../inbox/inbox-producer.port';
import { INBOX_TASK_THREAD, type InboxTaskThread } from '../inbox/inbox-task-thread.port';
import { SAFETY_GATE, type SafetyGate } from '../safety/safety-gate.port';
import { AgentToolService } from './agent-tool.service';

/** `null`: it was done. Otherwise a `HeldActionProblem` or the sentence of the refusing service. */
type Refusal = HeldActionProblem | string | null;

const PAUSE_RAILS: readonly (string | null)[] = ['platform-stop', 'workspace-pause', 'scope-pause'];

/** The notice is English, like every one the server writes. */
const PROBLEM_SENTENCES: Readonly<Record<HeldActionProblem, string>> = {
    contentChanged: 'Its content was changed after it was stopped, so nothing was done.',
    switchedOff: 'This kind of work is switched off now. The level is set in Settings, Safety.',
    paused: 'Work is paused. Start it again and ask the Agent once more.',
    checkedByInbox:
        "The Agent's inbox checks every message, so this one waits there as a decision of its own.",
    agentGone: 'The Agent was deleted.',
    toolGone: 'The Agent may not do this any more. Check its permissions and ask it again.',
    interrupted:
        'The server stopped in the middle. Check whether it was done before you ask the Agent again.',
};

/**
 * AW-24 T26/T27: does an action the trust ladder had stopped, once, with the content the person
 * saw, after they approved it.
 *
 * It goes through the Agent's own tools, so a permission taken away since then refuses it here as
 * it would in a run, and through the safety gate, where every rail except the answered one still
 * applies.
 */
@Injectable()
export class HeldActionExecutor {
    private readonly logger = new Logger(HeldActionExecutor.name);

    constructor(
        private readonly heldActions: HeldActionService,
        private readonly agents: AgentRepository,
        private readonly tools: AgentToolService,
        @Optional() @Inject(SAFETY_GATE) private readonly gate?: SafetyGate,
        @Optional() private readonly activityLog?: ActivityLogService,
        @Optional() @Inject(INBOX_PRODUCER) private readonly inbox?: InboxProducer,
        @Optional() @Inject(INBOX_TASK_THREAD) private readonly thread?: InboxTaskThread,
    ) {}

    @OnEvent(AgentActionProposalDecidedEvent.EVENT_NAME, { async: true })
    async handleProposalDecided(event: AgentActionProposalDecidedEvent): Promise<void> {
        const isApproved = event.status === 'approved' && event.decidedVia === 'user';
        if (!isApproved || event.payload?.kind !== HELD_TOOL_CALL_PROPOSAL_KIND) return;
        try {
            await this.carryOut(event.proposalId);
        } catch (error) {
            this.logger.error(`Approved action ${event.proposalId}: ${messageOf(error)}`);
        }
    }

    /** Safe to call twice: only the caller that claims the row does anything. */
    async carryOut(proposalId: string): Promise<void> {
        if (!(await this.heldActions.claim(proposalId))) return;
        const row = await this.heldActions.findById(proposalId);
        if (!row) return;
        let refusal: Refusal;
        try {
            refusal = await this.perform(row);
        } catch (error) {
            refusal = messageOf(error);
        }
        if (refusal === null) {
            await this.finishDone(row);
            return;
        }
        await this.finishFailed(row, refusal);
    }

    /**
     * What a server that stopped in the middle left behind. An action that had begun is not tried
     * again: it may have been done, so its person is asked to look.
     */
    async finishLeftBehind(now: Date = new Date()): Promise<{ started: number; closed: number }> {
        const running = await this.heldActions.findLeftRunning(now);
        for (const row of running) {
            await this.finishFailed(row, 'interrupted');
        }
        const approved = await this.heldActions.findLeftApproved(now);
        for (const row of approved) {
            await this.carryOut(row.id);
        }
        return { started: approved.length, closed: running.length };
    }

    private async perform(row: AgentActionProposal): Promise<Refusal> {
        const { payload } = row;
        if (!isHeldToolCallPayload(payload) || !fitsItsFingerprint(row)) return 'contentChanged';
        const agent = await this.agents.findById(row.agentId);
        if (!agent || agent.userId !== row.userId) return 'agentGone';
        const stopped = await this.askGate(row, agent, payload);
        if (stopped) return stopped;
        const { tools } = await this.tools.resolveGrantedTools(agent, {
            runId: row.runId ?? 'no-run',
            editsThisRunByFile: new Set(),
            withoutToolServers: true,
            ...(payload.heldTaskId ? { taskId: payload.heldTaskId } : {}),
        });
        const tool = tools.find((candidate) => candidate.name === payload.tool);
        if (!tool) return 'toolGone';
        return refusalIn(await tool.invoke(payload.args));
    }

    private async askGate(
        row: AgentActionProposal,
        agent: Agent,
        payload: HeldToolCallPayload,
    ): Promise<Refusal> {
        if (!this.gate) return null;
        const verdict = await this.gate.evaluate({
            entryPointId: payload.tool,
            toolName: payload.tool,
            userId: row.userId,
            agentId: agent.id,
            runId: row.runId ?? null,
            subjectType: 'run',
            subjectId: row.runId ?? null,
            tenantId: agent.tenantId ?? null,
            organizationId: agent.organizationId ?? null,
            approvedByPerson: true,
        });
        if (verdict.decision === 'allow') return null;
        if (verdict.reasonCode === 'rung-off') return 'switchedOff';
        if (PAUSE_RAILS.includes(verdict.railId)) return 'paused';
        return verdict.summary ?? 'A safety rail refused this action.';
    }

    private async finishDone(row: AgentActionProposal): Promise<void> {
        await this.heldActions.markExecuted(row.id);
        await this.tell(row, true, `Did what was approved: ${row.title}`);
    }

    private async finishFailed(row: AgentActionProposal, refusal: string): Promise<void> {
        const reason = await this.heldActions.markFailed(row.id, refusal);
        this.logger.warn(`Approved action ${row.id} was not done: ${reason}`);
        await this.tell(row, false, `Could not do what was approved: ${row.title}`);
        const sentence = isHeldActionProblem(reason) ? PROBLEM_SENTENCES[reason] : reason;
        await this.quietly(row, 'notice', async () => {
            await this.inbox?.notice(row.userId, {
                title: 'An approved action was not done',
                body: `You approved this, but it was not done: ${row.title}\n\n${sentence}`,
                agentId: row.agentId,
                agentRunId: row.runId ?? null,
            });
        });
    }

    /** The activity and the thread of the run's Task. */
    private async tell(row: AgentActionProposal, done: boolean, summary: string): Promise<void> {
        const actionType = done
            ? ActivityActionType.SAFETY_HELD_ACTION_EXECUTED
            : ActivityActionType.SAFETY_HELD_ACTION_FAILED;
        await this.quietly(row, 'activity', async () => {
            await this.activityLog?.log({
                userId: row.userId,
                actionType,
                action: actionType,
                status: done ? ActivityStatus.COMPLETED : ActivityStatus.FAILED,
                summary: summary.slice(0, 500),
                actorKind: 'agent',
                actorAgentId: row.agentId,
                details: {
                    title: row.title,
                    category: row.category ?? null,
                    proposalId: row.id,
                    runId: row.runId ?? null,
                },
            });
        });
        const taskId = isHeldToolCallPayload(row.payload) ? row.payload.heldTaskId : null;
        if (!taskId) return;
        await this.quietly(row, 'Task thread', async () => {
            await this.thread?.approvedActionFinished?.({
                userId: row.userId,
                taskId,
                action: row.title,
                done,
            });
        });
    }

    /** What was done stays done when telling about it fails. */
    private async quietly(
        row: AgentActionProposal,
        what: string,
        tell: () => Promise<void>,
    ): Promise<void> {
        try {
            await tell();
        } catch (error) {
            this.logger.warn(`Approved action ${row.id}: ${what} failed: ${messageOf(error)}`);
        }
    }
}

function refusalIn(result: unknown): Refusal {
    if (typeof result !== 'object' || result === null) return null;
    const { error, held } = result as { error?: unknown; held?: unknown };
    if (typeof error === 'string') return error;
    if (held === true) return 'checkedByInbox';
    return null;
}

function messageOf(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
}
