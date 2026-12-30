'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { PublishedColumnDto } from '@ever-works/contracts/api';
import { cn } from '@/lib/utils/cn';
import { PUBLISHED_COLUMN_LOOKS } from './published-columns';
import { PublishedTaskCard } from './PublishedTaskCard';

export function publishedColumnTotal(column: PublishedColumnDto): number {
    return column.cards.length + column.moreCount;
}

export function PublishedColumn({ column, now }: { column: PublishedColumnDto; now: number }) {
    const t = useTranslations('share');
    const headingId = useId();
    const look = PUBLISHED_COLUMN_LOOKS[column.key];

    return (
        <section aria-labelledby={headingId} className="flex min-w-0 flex-col">
            <div className="sticky top-0 z-10 bg-background dark:bg-background-dark md:static">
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
                    <h2
                        id={headingId}
                        className="min-w-0 flex-1 truncate text-sm font-semibold text-text dark:text-text-dark"
                    >
                        {t(`columns.${look.nameKey}`)}
                    </h2>
                    <span
                        className={cn(
                            'rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
                            look.countClass,
                        )}
                    >
                        {publishedColumnTotal(column)}
                    </span>
                </div>
            </div>

            <div className="flex-1 rounded-b-lg border border-t-0 border-border dark:border-border-dark p-2">
                {column.cards.length === 0 ? (
                    <p className="px-1 py-3 text-xs text-text-muted dark:text-text-secondary-dark">
                        {t('emptyColumn')}
                    </p>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {column.cards.map((card, index) => (
                            <PublishedTaskCard
                                key={`${index}-${card.title}`}
                                card={card}
                                now={now}
                            />
                        ))}
                    </ul>
                )}
                {column.moreCount > 0 && (
                    <p className="px-1 pt-2 text-xs text-text-muted dark:text-text-secondary-dark">
                        {t('more', { count: column.moreCount })}
                    </p>
                )}
            </div>
        </section>
    );
}
