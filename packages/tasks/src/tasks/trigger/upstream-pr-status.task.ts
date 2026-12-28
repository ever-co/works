import { Module } from '@nestjs/common';
import { logger, schedules } from '@trigger.dev/sdk';
import { UPSTREAM_PR_STATUS_CRON } from '@ever-works/contracts';
import { getOptionalProvider } from '@ever-works/agent/utils';
import { config } from '@ever-works/agent/config';
import { TriggerInternalModule } from '../../trigger/worker/modules/trigger-internal.module';
import { TriggerInternalApiClient } from '../../trigger/worker/services/trigger-internal-api.client';
import { createRemoteProxy } from '../../trigger/worker/remote-proxy';
import { errorText } from '../../trigger/worker/utils/error-text.utils';
import { withWorkerContext } from '../../trigger/worker/utils/worker-context.utils';

/**
 * APW-09 T18, first half — `upstream-pr-status`: every ten minutes, what became of the pull
 * requests an App Work opened on its original project (plan §7).
 *
 * `UpstreamStatusService.runSweep` does the work in the API, where the records, the lock and the
 * git provider are; a Trigger worker has none of them. Without Trigger.dev the API runs the same
 * pass on the same schedule (`UpstreamPrStatusCronService`).
 *
 * A failed tick is reported and not thrown: the next one, ten minutes later, is the retry.
 */

export const UPSTREAM_PR_STATUS_TASK_ID = 'upstream-pr-status' as const;

export const UPSTREAM_PR_STATUS_SEAM = Symbol('UPSTREAM_PR_STATUS_SEAM');

export interface UpstreamPrStatusSeam {
    runSweep(): Promise<unknown>;
}

export interface UpstreamPrStatusTaskResult {
    status: 'swept' | 'skipped' | 'failed';
    jobId: string;
    reason: string | null;
    error: string | null;
    summary: Record<string, unknown> | null;
}

type UpstreamPrStatusOutcome = Omit<UpstreamPrStatusTaskResult, 'jobId'>;

@Module({
    imports: [TriggerInternalModule],
    providers: [
        {
            provide: UPSTREAM_PR_STATUS_SEAM,
            useFactory: (apiClient: TriggerInternalApiClient) =>
                createRemoteProxy(apiClient, 'UpstreamStatusService'),
            inject: [TriggerInternalApiClient],
        },
    ],
})
export class UpstreamPrStatusWorkerModule {}

function skippedOutcome(
    reason: string,
    summary: Record<string, unknown> | null = null,
): UpstreamPrStatusOutcome {
    return { status: 'skipped', reason, error: null, summary };
}

function failedOutcome(reason: string, error: string): UpstreamPrStatusOutcome {
    return { status: 'failed', reason, error, summary: null };
}

/** The service's summary as it came over the wire. Anything unreadable counts as a failure. */
function readSummary(answer: unknown): UpstreamPrStatusOutcome {
    const isObject = typeof answer === 'object' && answer !== null;
    if (isObject && 'skipped' in answer) {
        const summary = answer as Record<string, unknown>;
        if (summary.skipped === null) {
            return { status: 'swept', reason: null, error: null, summary };
        }
        if (typeof summary.skipped === 'string') {
            return skippedOutcome(summary.skipped, summary);
        }
    }
    return failedOutcome('unrecognisedSweepResult', 'the sweep answered without a summary');
}

async function sweepThrough(
    seam: UpstreamPrStatusSeam | undefined,
): Promise<UpstreamPrStatusOutcome> {
    if (!seam?.runSweep) return skippedOutcome('runnerUnavailable');
    try {
        return readSummary(await seam.runSweep());
    } catch (error) {
        return failedOutcome('sweepFailed', errorText(error));
    }
}

/** The run body, exported so that the specs drive this function. */
export async function runUpstreamPrStatusTask(): Promise<UpstreamPrStatusTaskResult> {
    const jobId = UPSTREAM_PR_STATUS_TASK_ID;
    if (!config.everWorks.apps.worksEnabled()) {
        return { jobId, ...skippedOutcome('appWorksDisabled') };
    }
    return withWorkerContext(
        'UpstreamPrStatus',
        async (appContext): Promise<UpstreamPrStatusTaskResult> => {
            const seam = getOptionalProvider<UpstreamPrStatusSeam>(
                appContext,
                UPSTREAM_PR_STATUS_SEAM,
            );
            const outcome = await sweepThrough(seam);
            const line = {
                status: outcome.status,
                reason: outcome.reason,
                error: outcome.error,
                ...(outcome.summary ?? {}),
            };
            if (outcome.status === 'failed') {
                logger.error('upstream-pr-status finished', line);
            } else {
                logger.info('upstream-pr-status finished', line);
            }
            return { jobId, ...outcome };
        },
        UpstreamPrStatusWorkerModule,
    );
}

export const upstreamPrStatusTask = schedules.task({
    id: UPSTREAM_PR_STATUS_TASK_ID,
    cron: UPSTREAM_PR_STATUS_CRON,
    maxDuration: 300,
    run: async () => runUpstreamPrStatusTask(),
});
