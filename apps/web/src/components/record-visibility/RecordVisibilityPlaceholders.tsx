'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';

/** The bars carry the text of a usual record, so they are as high as what replaces them. */
const BAR =
    'select-none rounded box-decoration-clone bg-surface-secondary text-transparent dark:bg-surface-secondary-dark';

export function VisibilityPlaceholder() {
    const t = useTranslations('recordVisibility.control');
    const usualChoice = t('automaticWith', { value: t('organization') });
    return (
        <div role="status" data-testid="visibility-control-loading">
            <span className="sr-only">{t('loading')}</span>
            <div className="flex animate-pulse flex-col gap-1" aria-hidden="true">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className={cn(BAR, 'h-4 w-4')} />
                    <span className={cn(BAR, 'font-medium')}>{t('label')}</span>
                    <span className={cn(BAR, 'truncate border border-transparent py-1 pe-8 ps-2')}>
                        {usualChoice}
                    </span>
                </div>
                <p className="text-xs">
                    <span className={BAR}>{t('automaticHint')}</span>
                </p>
            </div>
        </div>
    );
}

/** Silent for screen readers: the placeholder of the visibility above it already speaks. */
export function RecordTeamsPlaceholder() {
    const t = useTranslations('recordVisibility.teams');
    return (
        <div
            className="animate-pulse text-sm"
            aria-hidden="true"
            data-testid="record-teams-editor-loading"
        >
            <p>
                <span className={cn(BAR, 'font-medium')}>{t('label')}</span>
            </p>
            <p>
                <span className={BAR}>{t('none')}</span>
            </p>
        </div>
    );
}
