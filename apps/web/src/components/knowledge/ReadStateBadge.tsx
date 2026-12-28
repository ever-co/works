'use client';

import { useTranslations } from 'next-intl';
import type { KbReadState } from '@/lib/api/knowledge-library-types';
import { cn } from '@/lib/utils/cn';

const PILL =
    'inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none';

/**
 * New (never opened) or Updated (changed since the person last read it).
 * Renders nothing for a document they have read. The meaning is in the word,
 * so it never depends on colour.
 */
export function ReadStateBadge({ state, testId }: { state: KbReadState; testId?: string }) {
    const t = useTranslations('dashboard.memoryPage.library');
    if (state === 'read') return null;

    const isNew = state === 'new';
    const label = isNew ? t('badgeNew') : t('badgeUpdated');
    const tooltip = isNew ? t('badgeNewHint') : t('badgeUpdatedHint');
    return (
        <span
            data-testid={testId}
            data-read-state={state}
            title={tooltip}
            className={cn(
                PILL,
                isNew
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-primary/60 text-text dark:text-text-dark',
            )}
        >
            {label}
        </span>
    );
}

/**
 * Something in this folder (or in the whole library) is new or changed. The
 * dot keeps its place while it is off, so the row never moves.
 */
export function UnreadDot({ visible, className }: { visible: boolean; className?: string }) {
    const t = useTranslations('dashboard.memoryPage.library');
    const hint = visible ? t('unreadDotHint') : undefined;
    return (
        <span
            data-unread={visible ? 'true' : 'false'}
            title={hint}
            className={cn('inline-flex h-1.5 w-1.5 shrink-0', className)}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'h-full w-full rounded-full bg-primary transition-opacity',
                    visible ? 'opacity-100' : 'opacity-0',
                )}
            />
            {visible ? <span className="sr-only">{hint}</span> : null}
        </span>
    );
}
