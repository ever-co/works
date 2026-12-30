'use client';

import { AlertTriangle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { WorkMetricsSourceStatus } from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import type { Goal, GoalWindow } from '@/lib/api/goals';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';

const NO_WINDOWS: readonly string[] = [];
const GOAL_WINDOWS: readonly string[] = [
    'day',
    'week',
    'month',
    'total',
    'point',
] satisfies GoalWindow[];

function isGoalWindow(window: string): window is GoalWindow {
    return GOAL_WINDOWS.includes(window);
}

/** A finished or archived Goal is not measured any more, so there is nothing to put right. */
export function isStillMeasured(goal: Goal): boolean {
    return goal.status !== 'completed' && !goal.archivedAt;
}

/** Whether the server named a problem of the source, so that this notice says it. */
export function hasSourceProblem(source: WorkMetricsSourceStatus | null): boolean {
    const state = source?.state ?? 'notChecked';
    return state !== 'ready' && state !== 'notChecked';
}

/**
 * Says why a Goal that measures a Work gets no number, and what to do about it. Shows nothing
 * while the number can be read, or when the server could not tell.
 */
export function GoalMetricSourceNotice({
    goal,
    source,
}: {
    goal: Goal;
    source: WorkMetricsSourceStatus | null;
}) {
    const t = useTranslations('dashboard.goalDetail');
    const locale = useLocale();
    const state = source?.state ?? 'notChecked';

    if (state === 'ready' || state === 'notChecked') return null;
    if (!isStillMeasured(goal)) return null;

    const windowNames = (source?.supportedWindows ?? NO_WINDOWS)
        .filter(isGoalWindow)
        .map((window) => t(`window.${window}`));
    const values = {
        provider: source?.providerName ?? t('workMetrics.source'),
        windows: new Intl.ListFormat(locale, { type: 'conjunction' }).format(windowNames),
        window: t(`window.${goal.window}`),
        metric: goal.metricSource?.metricId ?? '',
    };
    const pluginsWorkId = state === 'analyticsNotConnected' ? source?.workId : null;

    return (
        <div
            role="status"
            data-testid="goal-metric-source-notice"
            className={cn(
                'flex items-start gap-3 rounded-xl border p-4',
                'border-warning/30 bg-warning/10',
            )}
        >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 flex-1 break-words text-xs">
                <p className="text-sm font-medium text-text dark:text-text-dark">
                    {t(`workMetrics.${state}.title`)}
                </p>
                <p className="mt-1 text-text-secondary dark:text-text-secondary-dark">
                    {t(`workMetrics.${state}.body`, values)}
                </p>
                {pluginsWorkId ? (
                    <Link
                        href={ROUTES.DASHBOARD_WORK_PLUGINS(pluginsWorkId)}
                        className="mt-2 inline-flex font-medium text-primary hover:underline dark:text-primary-dark"
                    >
                        {t('workMetrics.openPlugins')}
                    </Link>
                ) : null}
            </div>
        </div>
    );
}
