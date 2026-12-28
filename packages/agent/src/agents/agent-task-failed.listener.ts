import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import { TaskRepository } from '../database/repositories/task.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import { TaskStatus } from '../entities/task.entity';
import { NotificationService } from '../notifications/notification.service';
import { agentTaskFailureReason } from './agent-task-failure-reason';

const FLEET_RUNNER_PREFIX = 'fleet-node:';

/** The Task needs nobody any more, so a run that failed on it is no news. */
const CLOSED_STATUSES: ReadonlySet<TaskStatus> = new Set([TaskStatus.DONE, TaskStatus.CANCELLED]);

/**
 * - An answer in the chat of a Task is not the work on the Task.
 * - A run with a narrowed scope is a review, or work another Agent handed on
 *   and gets the result of.
 * - A failed run on a person's own computer already files an Inbox notice.
 */
function isLeftOut(run: AgentRun): boolean {
    const isDelegated = Boolean(run.delegationScope);
    const isOnOwnComputer = run.runnerKind?.startsWith(FLEET_RUNNER_PREFIX) ?? false;
    return run.triggerKind !== 'task' || isDelegated || isOnOwnComputer;
}

/**
 * Tells the owner of a Task that the run of an Agent on it failed
 * (`agent_task_failed`).
 *
 * A run is written as failed only after its last attempt: while the worker
 * tries again, the same run stays open. So one failed run is one notification.
 */
@Injectable()
export class AgentTaskFailedListener {
    private readonly logger = new Logger(AgentTaskFailedListener.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly agents: AgentRepository,
        private readonly tasks: TaskRepository,
        @Optional() private readonly notifications?: NotificationService,
    ) {}

    /** Not awaited: the terminal write waits for its listeners, and must not wait for this. */
    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    handleRunTerminal(event: AgentRunTerminalEvent): void {
        void this.tellFailed(event);
    }

    async tellFailed(event: AgentRunTerminalEvent): Promise<void> {
        if (!this.notifications || event.status !== 'failed') {
            return;
        }
        try {
            const run = await this.runs.findById(event.runId);
            if (!run?.taskId || isLeftOut(run)) {
                return;
            }
            const task = await this.tasks.findById(run.taskId);
            if (!task || CLOSED_STATUSES.has(task.status)) {
                return;
            }
            const agent = await this.agents.findById(run.agentId);
            await this.notifications.notifyAgentTaskFailed({
                userId: task.userId,
                taskId: task.id,
                taskTitle: task.title,
                runId: run.id,
                agentName: agent?.name ?? '',
                reason: agentTaskFailureReason(run.errorMessage),
            });
        } catch (error) {
            this.logger.warn(`Failed to tell about the failed run ${event.runId}: ${error}`);
        }
    }
}
