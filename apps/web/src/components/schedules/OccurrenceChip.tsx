'use client';

import { useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import { cn } from '@/lib/utils/cn';
import { OccurrenceOutcomeLabel } from './OccurrenceOutcomeLabel';
import { OccurrencePanel } from './OccurrencePanel';
import type { CalendarChip } from './schedule-calendar.shared';
import { OUTCOME_LOOKS } from './schedule-outcomes';
import { useCalendarTimeText } from './use-calendar-time-text';

/**
 * One time of a schedule in the calendar: when, what became of it and the name.
 * It opens a small panel with the details and the links.
 */
export function OccurrenceChip({ chip }: { chip: CalendarChip }) {
    const t = useTranslations('dashboard.schedules.calendar');
    const timeText = useCalendarTimeText();
    const first = chip.times[0].expectedAt;
    const isSingle = chip.times.length === 1;
    const manyTimes = t('times', { count: chip.times.length });
    const shortTime = isSingle ? timeText.time(first) : manyTimes;
    const fullTime = isSingle ? timeText.dayAndTime(first) : `${timeText.day(first)}, ${manyTimes}`;
    const look = OUTCOME_LOOKS[chip.outcome];

    return (
        <Popover.Root>
            <Popover.Trigger asChild>
                <button
                    type="button"
                    data-testid="schedule-occurrence"
                    data-outcome={chip.outcome}
                    aria-label={t('chipName', {
                        schedule: chip.schedule.name,
                        when: fullTime,
                        outcome: t(`outcomes.${look.labelKey}`),
                    })}
                    className={cn(
                        'block w-full min-w-0 rounded-md border px-2 py-1 text-start text-[11px] leading-4 transition-colors',
                        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                        look.chip,
                    )}
                >
                    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                        <span className="font-medium tabular-nums text-text dark:text-text-dark">
                            {shortTime}
                        </span>
                        <OccurrenceOutcomeLabel outcome={chip.outcome} />
                    </span>
                    <bdi
                        dir="auto"
                        className="block truncate text-text-secondary dark:text-text-secondary-dark"
                    >
                        {chip.schedule.name}
                    </bdi>
                </button>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    side="bottom"
                    align="start"
                    sideOffset={4}
                    collisionPadding={16}
                    aria-label={chip.schedule.name}
                    data-testid="schedule-occurrence-panel"
                    className="z-50 max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-card-border bg-card p-3 text-xs shadow-lg focus:outline-none dark:border-border-secondary-dark dark:bg-gray-900"
                >
                    <OccurrencePanel chip={chip} />
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
