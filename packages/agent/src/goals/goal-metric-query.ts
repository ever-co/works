import { WORK_METRICS_SOURCE_ID } from '@ever-works/contracts';
import type { MetricQuery } from '@ever-works/plugin';
import type { Goal, GoalMetricSource, GoalWindow } from '../entities/goal.entity';

/** True when the Goal reads the numbers of one Work through the platform's built-in source. */
export function readsWorkMetrics(source: GoalMetricSource | null | undefined): boolean {
    return source?.pluginId === WORK_METRICS_SOURCE_ID;
}

/** The Goal's own Work stands in when a Work source names none in its params. */
function metricParams(
    goal: Pick<Goal, 'workId'>,
    source: GoalMetricSource,
): Record<string, unknown> | undefined {
    const needsWork = readsWorkMetrics(source) && !source.params?.workId;
    if (!needsWork || !goal.workId) return source.params;
    return { ...source.params, workId: goal.workId };
}

/** What a Goal, one of its criteria or one of its constraints asks the metrics facade for. */
export function goalMetricQuery(
    goal: Pick<Goal, 'workId'>,
    source: GoalMetricSource,
    window: GoalWindow,
): MetricQuery {
    const query: MetricQuery = { metricId: source.metricId, window };
    const params = metricParams(goal, source);
    if (params) query.params = params;
    return query;
}
