'use client';

import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import {
    FEED_AWAY_SCAN_MAX,
    FEED_AWAY_WINDOW_DAYS,
    FEED_KINDS,
    type FeedAwaySummaryDto,
    type FeedAwaySummaryResponseDto,
} from '@ever-works/contracts';
import { cn } from '@/lib/utils/cn';
import { EMPTY_FEED_FILTERS, sameFeedFilters, type FeedFilterState } from './feed-filters';
import { formatAwayDuration } from './feed-time';

interface FeedAwayCardProps {
    away: FeedAwaySummaryResponseDto | null;
    filters: FeedFilterState;
    retrying: boolean;
    onFilter: (filters: FeedFilterState) => void;
    /** Back to the filters the person had before selecting a number. */
    onLeaveFilter: () => void;
    onRetry: () => void;
    onDismiss: () => void;
}

const buttonBase =
    'inline-flex items-center rounded-full px-3 py-1 text-xs tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const buttonOn = 'bg-button-primary dark:bg-button-primary-dark text-white dark:text-black';
const buttonOff =
    'bg-surface-secondary dark:bg-white/9 text-text-secondary dark:text-text-secondary-dark hover:bg-surface-tertiary dark:hover:bg-white/20';
const note = 'text-xs text-text-muted dark:text-text-muted-dark';

/** "While you were away": how long, and what happened. Every number shows exactly its entries. */
export function FeedAwayCard({
    away,
    filters,
    retrying,
    onFilter,
    onLeaveFilter,
    onRetry,
    onDismiss,
}: FeedAwayCardProps) {
    const t = useTranslations('dashboard.feed.away');
    if (!away || away.state === 'none') return null;

    return (
        <section
            data-testid="feed-away-card"
            data-state={away.state}
            aria-labelledby="feed-away-title"
            className="space-y-3 rounded-xl border border-border dark:border-border-dark bg-card dark:bg-card-primary-dark px-4 py-3"
        >
            <div className="flex items-start justify-between gap-3">
                <h3
                    id="feed-away-title"
                    className="text-sm font-semibold text-text dark:text-text-dark"
                >
                    {t('title')}
                </h3>
                <button
                    type="button"
                    data-testid="feed-away-close"
                    onClick={onDismiss}
                    aria-label={t('close')}
                    title={t('close')}
                    className="-me-1 rounded-md p-1 text-text-muted dark:text-text-muted-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                    <X aria-hidden="true" className="h-4 w-4" />
                </button>
            </div>
            {away.state === 'ready' ? (
                <AwayCounts
                    summary={away.summary}
                    filters={filters}
                    onFilter={onFilter}
                    onLeaveFilter={onLeaveFilter}
                />
            ) : (
                <div role="alert" className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('failed')}
                    </p>
                    <button
                        type="button"
                        onClick={onRetry}
                        disabled={retrying}
                        className={cn(buttonBase, buttonOff, 'disabled:opacity-60')}
                    >
                        {t('retry')}
                    </button>
                </div>
            )}
        </section>
    );
}

function AwayCounts({
    summary,
    filters,
    onFilter,
    onLeaveFilter,
}: {
    summary: FeedAwaySummaryDto;
    filters: FeedFilterState;
    onFilter: (filters: FeedFilterState) => void;
    onLeaveFilter: () => void;
}) {
    const t = useTranslations('dashboard.feed.away');
    const tActors = useTranslations('dashboard.feed.actors');
    const locale = useLocale();
    const everything: FeedFilterState = { ...EMPTY_FEED_FILTERS, window: summary.window };
    const kinds = FEED_KINDS.filter((kind) => summary.byKind[kind] > 0);

    const filterButton = (key: string, label: string, target: FeedFilterState) => {
        const isOn = sameFeedFilters(target, filters);
        const toggle = () => {
            if (isOn) {
                onLeaveFilter();
                return;
            }
            onFilter(target);
        };
        return (
            <button
                key={key}
                type="button"
                data-testid="feed-away-filter"
                aria-pressed={isOn}
                onClick={toggle}
                className={cn(buttonBase, isOn ? buttonOn : buttonOff)}
            >
                {label}
            </button>
        );
    };

    return (
        <>
            <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                {t('duration', { duration: formatAwayDuration(summary.awayForMs, locale) })}
            </p>
            <div role="group" aria-label={t('countsGroup')} className="flex flex-wrap gap-1.5">
                {filterButton('total', t('total', { count: summary.total }), everything)}
                {kinds.map((kind) =>
                    filterButton(kind, t(`kinds.${kind}`, { count: summary.byKind[kind] }), {
                        ...everything,
                        kinds: [kind],
                    }),
                )}
            </div>
            {summary.topActors.length > 0 ? (
                <div
                    role="group"
                    aria-label={t('agentsGroup')}
                    className="flex flex-wrap items-center gap-1.5"
                >
                    {summary.topActors.map((actor) =>
                        filterButton(
                            actor.agentId,
                            `${actor.label || tActors('unknownAgent')} · ${actor.count.toLocaleString(locale)}`,
                            { ...everything, agentIds: [actor.agentId] },
                        ),
                    )}
                    {summary.otherActorCount > 0 ? (
                        <span className={note}>
                            {t('otherAgents', { count: summary.otherActorCount })}
                        </span>
                    ) : null}
                </div>
            ) : null}
            {summary.truncatedToWindow ? (
                <p className={note}>{t('onlyLastDays', { count: FEED_AWAY_WINDOW_DAYS })}</p>
            ) : null}
            {summary.truncatedToScanCap ? (
                <p className={note}>{t('onlyNewest', { count: FEED_AWAY_SCAN_MAX })}</p>
            ) : null}
        </>
    );
}
