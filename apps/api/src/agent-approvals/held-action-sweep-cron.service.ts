import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { HeldActionService } from '@ever-works/agent/agent-approvals';
import { HeldActionExecutor } from '@ever-works/agent/agents';
import { DistributedTaskLockService } from '@ever-works/agent/cache';

export const HELD_ACTION_SWEEP_LOCK_KEY = 'agent-approvals:held-action-sweep';

/**
 * AW-24 FR-25: a stopped action is brought up again after 7 days and dropped after 14, and what a
 * server left behind when it stopped is finished.
 *
 * It runs in the API like the other multi-replica sweeps, so it works the same on every job
 * runtime.
 */
@Injectable()
export class HeldActionSweepCronService {
    private readonly logger = new Logger(HeldActionSweepCronService.name);

    constructor(
        private readonly heldActions: HeldActionService,
        private readonly executor: HeldActionExecutor,
        private readonly taskLockService: DistributedTaskLockService,
    ) {}

    @Cron('0 */15 * * * *')
    async sweep(): Promise<void> {
        await this.taskLockService.runExclusive(HELD_ACTION_SWEEP_LOCK_KEY, () => this.pass(), {
            ttlMs: 14 * 60_000,
            onLocked: () =>
                this.logger.debug(
                    'Skipping the stopped actions because another instance holds the task lock',
                ),
        });
    }

    private async pass(): Promise<void> {
        await this.quietly('Waiting', () => this.heldActions.sweepWaiting());
        await this.quietly('Left behind', () => this.executor.finishLeftBehind());
    }

    /** A throw out of a @Cron handler is an unhandled rejection. */
    private async quietly(what: string, work: () => Promise<object>): Promise<void> {
        try {
            const counts = await work();
            const hasDoneAnything = Object.values(counts).some((count) => count > 0);
            if (!hasDoneAnything) return;
            this.logger.log(`${what} stopped actions: ${JSON.stringify(counts)}`);
        } catch (error) {
            const stack = error instanceof Error ? error.stack : String(error);
            this.logger.error(`${what} stopped actions could not be looked at`, stack);
        }
    }
}
