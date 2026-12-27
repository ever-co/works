'use client';

import { useTranslations } from 'next-intl';
import type { PublishedTaskCardDto, PublishedTaskPriority } from '@ever-works/contracts/api';
import { cn } from '@/lib/utils/cn';
import { usePublishedAge } from './PublishedAge';

const PRIORITY_TONES: Record<PublishedTaskPriority, string> = {
    p0: 'bg-danger/20 text-danger',
    p1: 'bg-danger/10 text-danger',
    p2: 'bg-warning/10 text-warning',
    p3: 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark',
    p4: 'bg-text-muted/10 text-text-muted dark:text-text-secondary-dark',
};

const CHIP_CLASS = 'max-w-full truncate rounded px-1.5 py-0.5 text-[11px]';

/** A card to read. Nothing on it opens anything: a visitor has nowhere to go from here. */
export function PublishedTaskCard({ card, now }: { card: PublishedTaskCardDto; now: number }) {
    const t = useTranslations('share');
    const tPriority = useTranslations('dashboard.tasksPage.priority');
    const ageOf = usePublishedAge(now);

    return (
        <li className="rounded-lg border border-card-border dark:border-border-dark bg-card dark:bg-card-primary-dark p-3.5">
            <h3
                dir="auto"
                className="line-clamp-3 text-sm font-medium text-text dark:text-text-dark break-words"
            >
                {card.title}
            </h3>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={cn(CHIP_CLASS, 'font-medium', PRIORITY_TONES[card.priority])}>
                    {tPriority(card.priority)}
                </span>
                {card.labels.map((label, index) => (
                    <span
                        key={`${index}-${label}`}
                        dir="auto"
                        className={cn(
                            CHIP_CLASS,
                            'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark',
                        )}
                    >
                        {label}
                    </span>
                ))}
                {card.stale && (
                    <span className={cn(CHIP_CLASS, 'font-medium bg-warning/10 text-warning')}>
                        {t('stale')}
                    </span>
                )}
            </div>

            {card.column === 'needs_you' && (
                <p className="mt-2 text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('waitingOnPerson')}
                </p>
            )}

            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-text-muted dark:text-text-secondary-dark">
                {card.agent ? (
                    <span dir="auto" className="min-w-0 truncate">
                        {card.agent.name}
                    </span>
                ) : (
                    <span />
                )}
                <time dateTime={card.lastProgressAt} className="shrink-0">
                    {ageOf(card.lastProgressAt)}
                </time>
            </div>
        </li>
    );
}
