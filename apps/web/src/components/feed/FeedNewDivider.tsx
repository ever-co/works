'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { FEED_UNSEEN_COUNT_MAX } from '@ever-works/contracts';

interface FeedNewDividerProps {
    /** `null` under a filter, where the number is not known. */
    count: number | null;
    marking: boolean;
    onMarkAllSeen: () => void;
}

/** Above the entries that are new on this visit. */
export function FeedNewDivider({ count, marking, onMarkAllSeen }: FeedNewDividerProps) {
    const t = useTranslations('dashboard.feed.seen');
    const locale = useLocale();

    let label = t('new');
    if (count !== null) {
        const isCapped = count >= FEED_UNSEEN_COUNT_MAX;
        const number = Math.min(count, FEED_UNSEEN_COUNT_MAX).toLocaleString(locale);
        label = t('newCount', { count: isCapped ? `${number}+` : number });
    }

    return (
        <div data-testid="feed-new-divider" className="flex items-center gap-3 px-3 pb-1">
            <span className="text-xs font-medium text-primary tabular-nums">{label}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-primary/40" />
            <button
                type="button"
                data-testid="feed-mark-all-seen"
                onClick={onMarkAllSeen}
                disabled={marking}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
                <Check aria-hidden="true" className="h-3.5 w-3.5" />
                {t('markAll')}
            </button>
        </div>
    );
}

/**
 * Above the newest entry already seen. Text only, without a role: it sits
 * inside the `role="feed"` list, which may own nothing but articles.
 */
export function FeedStopLine() {
    const t = useTranslations('dashboard.feed.seen');
    return (
        <div
            data-testid="feed-stop-line"
            className="flex items-center gap-3 px-3 py-1.5 text-xs font-medium text-text-muted dark:text-text-muted-dark"
        >
            <span className="h-px flex-1 bg-border dark:bg-border-dark" />
            <span>{t('stoppedHere')}</span>
            <span className="h-px flex-1 bg-border dark:bg-border-dark" />
        </div>
    );
}
