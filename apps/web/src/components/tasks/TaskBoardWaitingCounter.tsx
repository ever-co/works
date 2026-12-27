'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';

/**
 * "3 waiting on you": how many Tasks of the board have an open decision for the person looking
 * at it, and the switch that shows only those. `count` is `null` when it could not be read.
 */
export function TaskBoardWaitingCounter({
    count,
    active,
    onToggle,
}: {
    count: number | null;
    active: boolean;
    onToggle: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.board');
    const nothingToShow = count === 0 && !active;
    const label = count === null ? t('waitingOnYouUnknown') : t('waitingOnYou', { count });
    const title = active ? t('waitingShowAll') : t('waitingShowOnly');

    return (
        <button
            type="button"
            onClick={onToggle}
            disabled={nothingToShow}
            aria-pressed={active}
            title={title}
            data-testid="task-board-waiting"
            className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                active
                    ? 'border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-700/60 dark:bg-amber-900/40 dark:text-amber-300'
                    : 'border-border bg-surface text-text-muted dark:border-border-dark dark:bg-surface-dark dark:text-text-muted-dark',
                !nothingToShow &&
                    !active &&
                    'hover:text-text-secondary dark:hover:text-text-secondary-dark',
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    nothingToShow ? 'bg-slate-400' : 'bg-warning',
                )}
            />
            {label}
        </button>
    );
}
