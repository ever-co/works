import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { TaskRunDenormService } from './task-run-denorm.service';

/**
 * Puts the end of a cancelled run on its Task, so the board stops showing it as
 * running. The worker does that for the runs it finishes itself. A run that is
 * cancelled in the API has no worker that would, and a waiting one never had.
 *
 * Awaited by the cancel, so the next read of the Task has it already.
 */
@Injectable()
export class TaskRunCancelledListener {
    private readonly logger = new Logger(TaskRunCancelledListener.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly runDenorm: TaskRunDenormService,
    ) {}

    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    async handleRunTerminal(event: AgentRunTerminalEvent): Promise<void> {
        if (event.status !== 'cancelled') return;
        try {
            const run = await this.runs.findById(event.runId);
            // The Task shows its last working run, never an answer in its chat.
            const isOnATask = run?.triggerKind === 'task' || run?.triggerKind === 'manual';
            if (!run?.taskId || !isOnATask) return;
            await this.runDenorm.recordTerminal(run.taskId, run.id, 'cancelled');
        } catch (error) {
            this.logger.warn(`The end of run ${event.runId} is not on its Task: ${error}`);
        }
    }
}
