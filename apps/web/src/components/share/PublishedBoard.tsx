'use client';

import { useTranslations } from 'next-intl';
import type { PublishedBoardDto } from '@ever-works/contracts/api';
import { cn } from '@/lib/utils/cn';
import { PUBLISHED_COLUMN_LOOKS, PUBLISHED_COLUMN_ORDER } from './published-columns';
import { PublishedActivity } from './PublishedActivity';
import { PublishedAgents } from './PublishedAgents';
import { PublishedColumn, publishedColumnTotal } from './PublishedColumn';

const COLUMNS_CLASS = 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4';

/** Read out when a refresh changes a count: "In flight, 4 tasks". */
function ColumnCounts({ board }: { board: PublishedBoardDto }) {
    const t = useTranslations('share.columns');
    const tBoard = useTranslations('dashboard.tasksPage.board');

    return (
        <div className="sr-only" aria-live="polite">
            {board.columns.map((column) => (
                <p key={column.key}>
                    {tBoard('columnLabel', {
                        column: t(PUBLISHED_COLUMN_LOOKS[column.key].nameKey),
                        count: publishedColumnTotal(column),
                    })}
                </p>
            ))}
        </div>
    );
}

/** Everything a visitor sees of the workspace, and only that: the answer of the publish filters. */
export function PublishedBoard({ board, now }: { board: PublishedBoardDto; now: number }) {
    const t = useTranslations('share');
    const isEmpty = board.columns.every((column) => publishedColumnTotal(column) === 0);

    return (
        <div className="space-y-8">
            <ColumnCounts board={board} />
            {isEmpty ? (
                <p className="rounded-lg border border-border dark:border-border-dark px-4 py-16 text-center text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('empty')}
                </p>
            ) : (
                <div className={COLUMNS_CLASS}>
                    {board.columns.map((column) => (
                        <PublishedColumn key={column.key} column={column} now={now} />
                    ))}
                </div>
            )}
            <PublishedAgents agents={board.agents} />
            <PublishedActivity lines={board.recent} now={now} />
        </div>
    );
}

export function PublishedBoardSkeleton() {
    const t = useTranslations('share');

    return (
        <div className={COLUMNS_CLASS} aria-busy="true" data-testid="published-board-skeleton">
            {PUBLISHED_COLUMN_ORDER.map((key) => {
                const look = PUBLISHED_COLUMN_LOOKS[key];
                return (
                    <div key={key}>
                        <div
                            className={cn(
                                'flex items-center gap-2 rounded-t-lg border px-3 py-2.5',
                                look.headerClass,
                            )}
                        >
                            <span
                                aria-hidden="true"
                                className={cn('h-2 w-2 shrink-0 rounded-full', look.dotClass)}
                            />
                            <span className="truncate text-sm font-semibold text-text dark:text-text-dark">
                                {t(`columns.${look.nameKey}`)}
                            </span>
                        </div>
                        <div className="space-y-2 rounded-b-lg border border-t-0 border-border dark:border-border-dark p-2">
                            <div className="h-20 rounded-lg bg-surface-secondary dark:bg-surface-secondary-dark motion-safe:animate-pulse" />
                            <div className="h-20 rounded-lg bg-surface-secondary dark:bg-surface-secondary-dark motion-safe:animate-pulse" />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
