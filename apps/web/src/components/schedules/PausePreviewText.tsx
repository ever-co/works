'use client';

import { ArrowUpRight, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { SchedulePausePreview } from '@/lib/api/schedules';
import { runsInFlightHref } from './pause-everything.shared';
import { SchedulesDegradedNotice } from './SchedulesDegradedNotice';

/** What a pause of many schedules covers, what it leaves on and what goes on running. */
export function PausePreviewText({
    preview,
    agentId,
    hasFailed,
    onRetry,
}: {
    preview: SchedulePausePreview | null;
    agentId: string | null;
    hasFailed: boolean;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.schedules.pauseAll');
    const tCommon = useTranslations('dashboard.schedules');

    if (hasFailed) {
        return (
            <div role="alert" className="space-y-1 text-sm text-text dark:text-text-dark">
                <p>{t('countFailed')}</p>
                <button
                    type="button"
                    onClick={onRetry}
                    className="text-xs font-medium text-primary hover:underline"
                >
                    {tCommon('retry')}
                </button>
            </div>
        );
    }
    if (!preview) {
        return (
            <p
                role="status"
                className="flex items-center gap-2 text-sm text-text-muted dark:text-text-muted-dark"
            >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {t('counting')}
            </p>
        );
    }

    return (
        <div className="space-y-2 text-sm text-text dark:text-text-dark">
            <p className="font-medium" data-testid="schedules-pause-all-count">
                {mainSentence(t, preview, agentId)}
            </p>
            {!preview.tooMany && preview.count > 0 && (
                <ul className="list-disc space-y-1 ps-5 text-text-secondary dark:text-text-secondary-dark">
                    {preview.includesHeartbeat && <li>{heartbeatSentence(t, agentId)}</li>}
                    {preview.missionCount > 0 && (
                        <li>{t('withMissions', { count: preview.missionCount })}</li>
                    )}
                    {preview.leftOutCount > 0 && (
                        <li>{t('leftOut', { count: preview.leftOutCount })}</li>
                    )}
                    <li>{t('undoHint')}</li>
                </ul>
            )}
            {preview.inFlightRunCount > 0 && (
                <p>
                    {t('runsGoOn', { count: preview.inFlightRunCount })}{' '}
                    <Link
                        href={runsInFlightHref(agentId)}
                        target="_blank"
                        className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                        data-testid="schedules-pause-all-runs"
                    >
                        {t('showRuns')}
                        <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />
                    </Link>
                </p>
            )}
            <SchedulesDegradedNotice
                sources={preview.degraded}
                detail={t('unreadStayOn')}
                onRetry={onRetry}
            />
        </div>
    );
}

type Translate = ReturnType<typeof useTranslations<'dashboard.schedules.pauseAll'>>;

function heartbeatSentence(t: Translate, agentId: string | null): string {
    if (agentId) return t('withHeartbeat');
    return t('withHeartbeats');
}

function mainSentence(t: Translate, preview: SchedulePausePreview, agentId: string | null): string {
    const { count, limit } = preview;
    if (preview.tooMany && agentId) return t('tooManyOfAgent', { count, limit });
    if (preview.tooMany) return t('tooMany', { count, limit });
    if (count === 0) return t('nothingOn');
    return t('willPause', { count });
}
