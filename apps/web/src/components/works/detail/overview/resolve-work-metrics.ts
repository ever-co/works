import {
    isServerWorkMetricId,
    type WorkMetricId,
    type WorkMetricValue,
} from '@ever-works/contracts';

/**
 * What the Work detail page already has in hand.
 *
 * The counts ride on the Work payload as denormalized columns refreshed by
 * `DataGeneratorService.refreshDataCache`, so resolving them costs nothing —
 * no extra request, no loading state.
 */
export interface WorkMetricInputs {
    readonly itemsCount: number;
    readonly categoriesCount: number;
    readonly tagsCount: number;
    readonly comparisonsCount: number;
    readonly createdAt: string;
    readonly hasDeployment: boolean;
    readonly generationStatusLabel: string;
    readonly deployStatusLabel: string;
    /** The answer of `GET /works/:id/metrics`; `null` when it could not be read. */
    readonly serverMetrics: readonly WorkMetricValue[] | null;
}

/**
 * Metrics that need a connected metrics-provider plugin (analytics).
 *
 * Reporting these as `0` would be a lie that reads as a broken product —
 * "0 page views" and "we have no idea how many page views" are very
 * different statements. They resolve to `not_configured` so the tile can
 * offer a "connect analytics" affordance instead of a fake number.
 */
const PROVIDER_BACKED: ReadonlySet<WorkMetricId> = new Set<WorkMetricId>([
    'page-views',
    'sessions',
    'conversions',
]);

/** A number the server did not answer is unknown, so its tile must not read as `0`. */
function resolveServerMetric(
    id: WorkMetricId,
    answer: readonly WorkMetricValue[] | null,
): WorkMetricValue {
    const value = answer?.find((metric) => metric.id === id);
    return value ?? { id, state: 'error', reason: 'readFailed' };
}

function daysSince(iso: string): number {
    const created = new Date(iso).getTime();
    if (!Number.isFinite(created)) {
        return 0;
    }
    return Math.max(0, Math.floor((Date.now() - created) / (1000 * 60 * 60 * 24)));
}

/**
 * Resolve one metric from data already on the page.
 *
 * Never throws: a Work detail page must render even when a single tile
 * cannot be computed.
 */
export function resolveWorkMetric(id: WorkMetricId, inputs: WorkMetricInputs): WorkMetricValue {
    if (PROVIDER_BACKED.has(id)) {
        return { id, state: 'not_configured' };
    }
    if (isServerWorkMetricId(id)) {
        return resolveServerMetric(id, inputs.serverMetrics);
    }

    switch (id) {
        case 'total-items':
        case 'posts':
            return { id, state: 'ok', value: inputs.itemsCount };
        case 'categories':
            return { id, state: 'ok', value: inputs.categoriesCount };
        case 'tags':
            return { id, state: 'ok', value: inputs.tagsCount };
        case 'comparisons':
            return { id, state: 'ok', value: inputs.comparisonsCount };
        case 'generation-status':
            return { id, state: 'ok', value: inputs.generationStatusLabel };
        case 'deploy-status':
            return inputs.hasDeployment
                ? { id, state: 'ok', value: inputs.deployStatusLabel }
                : { id, state: 'not_deployed' };
        case 'days-active':
            return { id, state: 'ok', value: daysSince(inputs.createdAt) };
        default:
            return { id, state: 'error' };
    }
}

export function resolveWorkMetrics(
    ids: readonly WorkMetricId[],
    inputs: WorkMetricInputs,
): WorkMetricValue[] {
    return ids.map((id) => resolveWorkMetric(id, inputs));
}
