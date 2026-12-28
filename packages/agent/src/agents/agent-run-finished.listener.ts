import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import {
    AgentRunRepository,
    ATTENTION_REASON_STALE_PARKED,
} from '../database/repositories/agent-run.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import type { AgentRun, AgentRunTriggerKind } from '../entities/agent-run.entity';
import { NotificationService } from '../notifications/notification.service';

/**
 * The runs whose end nobody is told about here: an answer in a chat or a
 * Conversation is read where it was asked, a session on a computer has its
 * own notification (`fleet_session_finished`), and a run on a Task is told by
 * `AgentTaskNoticeService` once it is known whether it moved the Task.
 */
const TOLD_ELSEWHERE: ReadonlySet<AgentRunTriggerKind> = new Set<AgentRunTriggerKind>([
    'chat',
    'conversation',
    'session',
]);

function isToldElsewhere(run: AgentRun): boolean {
    const isTaskRun = run.triggerKind === 'task' && Boolean(run.taskId);
    return isTaskRun || TOLD_ELSEWHERE.has(run.triggerKind);
}

/**
 * Tells a person that one of their Agents finished a run, when they switched
 * `agent_run_finished` on.
 *
 * It listens to the terminal event and not to the run service, because a run
 * also ends in other places: on a person's own computer, and in the worker's
 * quality gate. A run the sweeper parked reads `completed` too, but it
 * stopped half-way and is offered back with a Resume button, so it is left out.
 * So is a run that ended with a question (`awaitingInput`): the question has its
 * own notification, and the run that takes the answer tells when it is done.
 */
@Injectable()
export class AgentRunFinishedListener {
    private readonly logger = new Logger(AgentRunFinishedListener.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly agents: AgentRepository,
        @Optional() private readonly notifications?: NotificationService,
    ) {}

    /** Not awaited: the terminal write waits for its listeners, and must not wait for this. */
    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    handleRunTerminal(event: AgentRunTerminalEvent): void {
        void this.tellFinished(event);
    }

    async tellFinished(event: AgentRunTerminalEvent): Promise<void> {
        const wasParked = event.attentionReason === ATTENTION_REASON_STALE_PARKED;
        if (!this.notifications || event.status !== 'completed' || wasParked) {
            return;
        }
        try {
            const run = await this.runs.findById(event.runId);
            if (!run || run.awaitingInput || isToldElsewhere(run)) {
                return;
            }
            const agent = await this.agents.findById(run.agentId);
            await this.notifications.notifyAgentRunFinished({
                userId: run.userId,
                runId: run.id,
                agentName: agent?.name ?? '',
            });
        } catch (error) {
            this.logger.warn(`Failed to tell about the finished run ${event.runId}: ${error}`);
        }
    }
}
