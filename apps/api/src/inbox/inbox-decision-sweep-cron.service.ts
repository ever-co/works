import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { InboxService } from '@ever-works/agent/inbox';

export const INBOX_DECISION_SWEEP_LOCK_KEY = 'inbox:decision-sweep';

/**
 * My Decisions (AW-03 FR-49) — puts aside the open decisions whose run was
 * cancelled and whose Task was deleted, within 30 minutes.
 *
 * It runs in the API like the other multi-replica sweeps, so it works the same
 * on every job runtime. One pass takes at most `INBOX_DECISION_SWEEP_MAX`; a
 * longer backlog is worked off over the next passes. Nothing is deleted: the
 * decisions move to the Archived tab, which says why, and can be restored.
 */
@Injectable()
export class InboxDecisionSweepCronService {
    private readonly logger = new Logger(InboxDecisionSweepCronService.name);

    constructor(
        private readonly inbox: InboxService,
        private readonly taskLockService: DistributedTaskLockService,
    ) {}

    @Cron(CronExpression.EVERY_30_MINUTES)
    async sweep(): Promise<void> {
        await this.taskLockService.runExclusive(
            INBOX_DECISION_SWEEP_LOCK_KEY,
            () => this.archiveSourceGone(),
            {
                ttlMs: 25 * 60_000,
                onLocked: () =>
                    this.logger.debug(
                        'Skipping the decision clean-up because another instance holds the task lock',
                    ),
            },
        );
    }

    private async archiveSourceGone(): Promise<void> {
        try {
            const archived = await this.inbox.archiveSourceGoneDecisions();
            if (archived > 0) {
                this.logger.log(`Archived ${archived} open decision(s) whose work is gone`);
            }
        } catch (error) {
            // A throw out of a @Cron handler is an unhandled rejection.
            const stack = error instanceof Error ? error.stack : String(error);
            this.logger.error('The decision clean-up failed', stack);
        }
    }
}
