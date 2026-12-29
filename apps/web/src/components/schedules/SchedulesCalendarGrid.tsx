'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { OccurrenceChip } from './OccurrenceChip';
import { chipsThatFit, type CalendarChip } from './schedule-calendar.shared';

interface CalendarGridProps {
    /** The shown days, in weeks from Monday. */
    weeks: string[][];
    chips: Map<string, CalendarChip[]>;
    today: string;
}

const CHIPS_PER_HOUR = 3;
const CHIPS_PER_MONTH_DAY = 3;
const CHIPS_PER_LISTED_DAY = 8;

/** The frame draws the outer lines: the corners of a table with joined borders cannot be round. */
const FRAME_STYLE = 'overflow-x-auto rounded-lg border border-border dark:border-border-dark';
const TABLE_STYLE = 'w-full min-w-[52rem] table-fixed border-collapse border-hidden text-start';
const CELL_STYLE = 'border border-border p-1 align-top dark:border-border-dark';
const HEADER_STYLE =
    'border border-border px-2 py-1.5 text-start text-xs font-medium text-text-muted dark:border-border-dark dark:text-text-muted-dark';
const TODAY_STYLE = 'bg-primary/5 text-primary';
/** Takes no room, and stays a cell: hidden as a whole, it leaves an empty column behind. */
const WEEK_NAME_STYLE = 'w-px border-hidden p-0';

/** A `YYYY-MM-DD` in the page's language. It is a day, not an instant, so no zone applies. */
function useDayText(options: Intl.DateTimeFormatOptions): (day: string) => string {
    const locale = useLocale();
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    return (day) => format.format(new Date(`${day}T00:00:00.000Z`));
}

/** The week as a table: a column for each day, a row for each hour in which something runs. */
export function CalendarWeekTable({ weeks, chips, today }: CalendarGridProps) {
    const t = useTranslations('dashboard.schedules.calendar');
    const locale = useLocale();
    const dayText = useDayText({ weekday: 'short', day: 'numeric' });
    const days = weeks[0];
    const all = days.flatMap((day) => chips.get(day) ?? []);
    const hours = [...new Set(all.map((chip) => chip.hour))].sort((a, b) => (a ?? -1) - (b ?? -1));
    const hourFormat = new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
    });
    const hourText = (hour: number) => hourFormat.format(Date.UTC(2023, 0, 1, hour));

    return (
        <div className={FRAME_STYLE}>
            <table className={TABLE_STYLE} data-testid="schedules-calendar-week">
                <thead>
                    <tr>
                        <th scope="col" className={cn(HEADER_STYLE, 'w-20')}>
                            {t('hour')}
                        </th>
                        {days.map((day) => (
                            <th
                                key={day}
                                scope="col"
                                aria-current={day === today ? 'date' : undefined}
                                className={cn(HEADER_STYLE, day === today && TODAY_STYLE)}
                            >
                                {dayText(day)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {hours.map((hour) => (
                        <tr key={hour ?? 'day'}>
                            <th scope="row" className={cn(HEADER_STYLE, 'align-top tabular-nums')}>
                                {hour === null ? t('wholeDay') : hourText(hour)}
                            </th>
                            {days.map((day) => (
                                <td key={day} className={CELL_STYLE}>
                                    <ChipList
                                        chips={(chips.get(day) ?? []).filter(
                                            (chip) => chip.hour === hour,
                                        )}
                                        limit={CHIPS_PER_HOUR}
                                    />
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** The month as a table: a row for each week, one chip for each schedule of a day. */
export function CalendarMonthTable({
    weeks,
    chips,
    today,
    month,
}: CalendarGridProps & { month: string }) {
    const t = useTranslations('dashboard.schedules.calendar');
    const weekdayText = useDayText({ weekday: 'short' });
    const dayNumber = useDayText({ day: 'numeric' });
    const fullDay = useDayText({ day: 'numeric', month: 'long' });

    return (
        <div className={FRAME_STYLE}>
            <table className={TABLE_STYLE} data-testid="schedules-calendar-month">
                <thead>
                    <tr>
                        <th scope="col" className={WEEK_NAME_STYLE}>
                            <span className="sr-only">{t('week')}</span>
                        </th>
                        {weeks[0].map((day) => (
                            <th key={day} scope="col" className={HEADER_STYLE}>
                                {weekdayText(day)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {weeks.map((week) => (
                        <tr key={week[0]}>
                            <th scope="row" className={WEEK_NAME_STYLE}>
                                <span className="sr-only">
                                    {t('weekOf', { day: fullDay(week[0]) })}
                                </span>
                            </th>
                            {week.map((day) => {
                                const isOtherMonth = !day.startsWith(month);
                                return (
                                    <td
                                        key={day}
                                        aria-current={day === today ? 'date' : undefined}
                                        className={cn(
                                            CELL_STYLE,
                                            'h-24',
                                            isOtherMonth &&
                                                'bg-surface-secondary/40 dark:bg-surface-secondary-dark/40',
                                            day === today && 'bg-primary/5',
                                        )}
                                    >
                                        <p
                                            className={cn(
                                                'px-1 pb-1 text-xs tabular-nums text-text-muted dark:text-text-muted-dark',
                                                day === today && 'font-semibold text-primary',
                                            )}
                                        >
                                            <span aria-hidden="true">{dayNumber(day)}</span>
                                            <span className="sr-only">{fullDay(day)}</span>
                                        </p>
                                        <ChipList
                                            chips={chips.get(day) ?? []}
                                            limit={CHIPS_PER_MONTH_DAY}
                                        />
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** The same days one below the other, for a screen too narrow for seven columns. */
export function CalendarDayList({ weeks, chips, today }: CalendarGridProps) {
    const days = weeks.flat().filter((day) => chips.has(day));
    return (
        <div className="space-y-4" data-testid="schedules-calendar-days">
            {days.map((day) => (
                <ListedDay
                    key={day}
                    day={day}
                    chips={chips.get(day) ?? []}
                    isToday={day === today}
                />
            ))}
        </div>
    );
}

function ListedDay({
    day,
    chips,
    isToday,
}: {
    day: string;
    chips: CalendarChip[];
    isToday: boolean;
}) {
    const headingId = useId();
    const dayText = useDayText({ weekday: 'long', day: 'numeric', month: 'long' });
    return (
        <section aria-labelledby={headingId} className="space-y-1.5">
            <h4
                id={headingId}
                aria-current={isToday ? 'date' : undefined}
                className={cn(
                    'text-xs font-medium text-text-muted dark:text-text-muted-dark',
                    isToday && 'text-primary dark:text-primary',
                )}
            >
                {dayText(day)}
            </h4>
            <ChipList chips={chips} limit={CHIPS_PER_LISTED_DAY} />
        </section>
    );
}

function ChipList({ chips, limit }: { chips: CalendarChip[]; limit: number }) {
    const t = useTranslations('dashboard.schedules.calendar');
    const [isOpen, setIsOpen] = useState(false);
    if (chips.length === 0) return null;

    const shown = isOpen ? chips : chipsThatFit(chips, limit);
    const hasMore = chips.length > limit;
    const toggleText = isOpen ? t('fewer') : t('more', { count: chips.length - limit });
    return (
        <>
            <ul className="space-y-1">
                {shown.map((chip) => (
                    <li key={chip.key}>
                        <OccurrenceChip chip={chip} />
                    </li>
                ))}
            </ul>
            {hasMore && (
                <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setIsOpen(!isOpen)}
                    data-testid="schedules-calendar-more"
                    className="mt-1 rounded px-1 text-[11px] font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                    {toggleText}
                </button>
            )}
        </>
    );
}
