import { Injectable, Logger, Optional } from '@nestjs/common';
import {
    AgentRunRepository,
    ATTENTION_REASON_STALE_PARKED,
} from '../database/repositories/agent-run.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import { TaskStatus, type Task } from '../entities/task.entity';
import { NotificationService } from '../notifications/notification.service';

/**
 * Did an Agent hand its work over with this move? A Task that leaves review
 * was handed over before: it is done because somebody accepted the work.
 */
export function isAgentHandover(from: TaskStatus, to: TaskStatus): boolean {
    const isHandedOver = to === TaskStatus.IN_REVIEW || to === TaskStatus.DONE;
    return isHandedOver && from !== TaskStatus.IN_REVIEW;
}

/**
 * A run the sweeper parked, and one that ended with a question for the owner,
 * read `completed` as well, but their work is not over.
 */
function isFinishedTaskRun(run: AgentRun): boolean {
    const wasParked = run.attentionReason === ATTENTION_REASON_STALE_PARKED;
    if (wasParked || run.awaitingInput) {
        return false;
    }
    return run.status === 'completed' && run.triggerKind === 'task';
}

/**
 * What the owner of a Task is told about the work of an Agent on it. A run
 * that moves its Task makes the notification about the Task
 * (`agent_task_completed`), any other finished run the one about the run
 * (`agent_run_finished`), never both.
 *
 * Every method is best-effort: the Task or the run is already written.
 */
@Injectable()
export class AgentTaskNoticeService {
    private readonly logger = new Logger(AgentTaskNoticeService.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly agents: AgentRepository,
        @Optional() private readonly notifications?: NotificationService,
    ) {}

    /**
     * Answers whether the owner sees a new notification about it. Without one
     * (In-app is off for the event) the owner keeps what a watcher gets.
     */
    async tellHandover(task: Task): Promise<boolean> {
        if (!this.notifications) {
            return false;
        }
        try {
            return await this.notifications.notifyAgentTaskCompleted({
                userId: task.userId,
                taskId: task.id,
                taskTitle: task.title,
                waitsForReview: task.status === TaskStatus.IN_REVIEW,
                runId: task.latestRunId,
            });
        } catch (error) {
            this.logger.warn(`Failed to tell that an Agent finished task ${task.id}: ${error}`);
            return false;
        }
    }

    /**
     * Called when everything a run does to its Task is over. Asked at the end
     * of the run itself, the move of the Task would still be to come.
     */
    async tellRunOver(runId: string): Promise<void> {
        if (!this.notifications) {
            return;
        }
        try {
            const run = await this.runs.findById(runId);
            if (!run || !isFinishedTaskRun(run)) {
                return;
            }
            const agent = await this.agents.findById(run.agentId);
            await this.notifications.notifyAgentRunFinished({
                userId: run.userId,
                runId: run.id,
                agentName: agent?.name ?? '',
            });
        } catch (error) {
            this.logger.warn(`Failed to tell about the finished run ${runId}: ${error}`);
        }
    }
}
