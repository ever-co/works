'use client';

import { AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
    WORK_METRICS_SOURCE_ID,
    type GoalCheckProblem,
    type WorkMetricsSourceStatus,
} from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import type { Goal } from '@/lib/api/goals';
import { DAY_AND_TIME, useDateTimeText } from '@/components/ui/show-datetime';
import { ROUTES } from '@/lib/constants';
import { hasSourceProblem, isStillMeasured } from './GoalMetricSourceNotice';

type PlaceLabel =
    'check.openSource' | 'check.openPlugins' | 'check.openUsage' | 'workMetrics.openPlugins';

interface Place {
    readonly href: string;
    readonly labelKey: PlaceLabel;
}

/** Where the person puts it right: the spending limit, the plugins of the Work, or the source itself. */
function placeToRepair(
    goal: Goal,
    problem: GoalCheckProblem,
    source: WorkMetricsSourceStatus | null,
): Place | null {
    if (problem === 'capReached') {
        return { href: ROUTES.DASHBOARD_USAGE, labelKey: 'check.openUsage' };
    }
    const pluginId = goal.metricSource?.pluginId;
    if (pluginId === WORK_METRICS_SOURCE_ID) {
        const workId = source?.workId;
        if (!workId) return null;
        return { href: ROUTES.DASHBOARD_WORK_PLUGINS(workId), labelKey: 'workMetrics.openPlugins' };
    }
    if (!pluginId) return null;
    if (problem === 'notConnected') {
        return { href: ROUTES.DASHBOARD_PLUGINS, labelKey: 'check.openPlugins' };
    }
    return { href: ROUTES.DASHBOARD_PLUGIN_DETAIL(pluginId), labelKey: 'check.openSource' };
}

/**
 * Says that the number of a Goal may be old: the last check failed, why, and when one last worked.
 * Leaves the word to {@link GoalMetricSourceNotice} when that one already names the cause.
 */
export function GoalCheckNotice({
    goal,
    source,
    canEdit,
}: {
    goal: Goal;
    source: WorkMetricsSourceStatus | null;
    canEdit: boolean;
}) {
    const t = useTranslations('dashboard.goalDetail');
    const dateTimeText = useDateTimeText();
    const problem = goal.lastCheckError;

    if (!problem || !goal.metricSource) return null;
    if (!isStillMeasured(goal) || hasSourceProblem(source)) return null;

    // Goals from before the checks were kept still know when their number was observed.
    const lastGood = goal.lastCheckedAt ?? goal.currentValueAt;
    const place = canEdit ? placeToRepair(goal, problem, source) : null;

    return (
        <div
            role="status"
            data-testid="goal-check-notice"
            className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4"
        >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 flex-1 break-words text-xs">
                <p className="text-sm font-medium text-text dark:text-text-dark">
                    {t('check.failed')} {t(`check.reasons.${problem}`)}
                </p>
                <p className="mt-1 text-text-secondary dark:text-text-secondary-dark">
                    {lastGood
                        ? t('check.lastGood', { date: dateTimeText(lastGood, DAY_AND_TIME) })
                        : t('check.neverGood')}
                </p>
                {place ? (
                    <Link
                        href={place.href}
                        className="mt-2 inline-flex font-medium text-primary hover:underline dark:text-primary-dark"
                    >
                        {t(place.labelKey)}
                    </Link>
                ) : null}
            </div>
        </div>
    );
}
