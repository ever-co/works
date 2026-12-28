import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { config } from '@ever-works/agent/config';
import { UpstreamStatusService } from '@ever-works/agent/upstream-pull-requests';
import { UPSTREAM_PR_STATUS_CRON } from '@ever-works/contracts';

/**
 * APW-09 T18 — the `upstream-pr-status` pass on an installation without Trigger.dev, on the
 * schedule the Trigger task uses. `runSweep` takes its own lock, so several API replicas run one
 * pass between them (the shape of `AppBuildSweepCronService`).
 */
@Injectable()
export class UpstreamPrStatusCronService {
    private readonly logger = new Logger(UpstreamPrStatusCronService.name);

    constructor(@Optional() private readonly statuses?: UpstreamStatusService) {}

    @Cron(UPSTREAM_PR_STATUS_CRON)
    async runStatusTick(): Promise<void> {
        const isTriggersJob = config.trigger.shouldUseTrigger();
        if (!this.statuses || isTriggersJob) return;
        if (!config.everWorks.apps.worksEnabled()) return;

        try {
            const summary = await this.statuses.runSweep();
            if (summary.skipped) {
                this.logger.debug(`upstream-pr-status pass skipped: ${summary.skipped}`);
                return;
            }
            const changed = summary.merged + summary.closed;
            if (changed > 0 || summary.failed > 0) {
                this.logger.log(
                    `upstream-pr-status pass: ${summary.scanned} read, ${summary.merged} merged, ` +
                        `${summary.closed} closed, ${summary.failed} failed`,
                );
            }
        } catch (error) {
            const text = error instanceof Error ? error.stack : String(error);
            this.logger.error('upstream-pr-status pass failed', text);
        }
    }
}
