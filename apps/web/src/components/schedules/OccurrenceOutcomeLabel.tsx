'use client';

import { useTranslations } from 'next-intl';
import type { ScheduleOccurrenceOutcome } from '@/lib/api/schedules';
import { cn } from '@/lib/utils/cn';
import { OUTCOME_LOOKS } from './schedule-outcomes';

/** The icon and the word of an outcome. */
export function OccurrenceOutcomeLabel({ outcome }: { outcome: ScheduleOccurrenceOutcome }) {
    const t = useTranslations('dashboard.schedules.calendar.outcomes');
    const { icon: Icon, labelKey, text } = OUTCOME_LOOKS[outcome];
    return (
        <span className={cn('inline-flex min-w-0 items-center gap-1', text)}>
            <Icon
                className={cn(
                    'h-3 w-3 shrink-0',
                    outcome === 'running' && 'motion-safe:animate-spin',
                )}
                aria-hidden="true"
            />
            <span className="truncate">{t(labelKey)}</span>
        </span>
    );
}
