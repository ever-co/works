import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { config } from '@ever-works/agent/config';
import { TaskRecurrenceDispatcherService } from '@ever-works/agent/tasks-domain';
import { TASK_STALL_SWEEP_CRON } from '@ever-works/contracts';

const TASK_STALL_SWEEP_LOCK_KEY = 'tasks:stall-sweep';

/** A pass is bounded; a lease a crashed replica left must lapse before the next one. */
const TASK_STALL_SWEEP_LOCK_TTL_MS = 30 * 60 * 1000;

/**
 * Task board: the six-hourly stall notices when Trigger.dev is not the runtime. Same cron and
 * same service call as the `task-stall-sweep` scheduled task, and the same fallback shape as
 * `SkillReadinessSweepCronService`: gated so the two never both run, locked so one replica
 * runs a pass.
 */
@Injectable()
export class TaskStallSweepCronService {
    private readonly logger = new Logger(TaskStallSweepCronService.name);

    constructor(
        private readonly dispatcher: TaskRecurrenceDispatcherService,
        private readonly taskLockService: DistributedTaskLockService,
    ) {}

    @Cron(TASK_STALL_SWEEP_CRON)
    async runSweep(): Promise<void> {
        if (config.trigger.shouldUseTrigger()) return;
        await this.taskLockService.runExclusive(TASK_STALL_SWEEP_LOCK_KEY, () => this.sweep(), {
            ttlMs: TASK_STALL_SWEEP_LOCK_TTL_MS,
        });
    }

    private async sweep(): Promise<void> {
        try {
            const summary = await this.dispatcher.notifyStalled();
            if (summary.stalledCount === 0) return;
            this.logger.log(
                `task-stall-sweep pass: ${summary.stalledCount} stalled, ` +
                    `${summary.notified} notified, ${summary.failed} failed`,
            );
        } catch (error) {
            const stack = error instanceof Error ? error.stack : String(error);
            this.logger.error('task-stall-sweep pass failed', stack);
        }
    }
}
