'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarX, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { formatWindowLabel } from '@/components/runs/RunsCalendarBar';
import { usePageTimeZone } from '@/components/time-zone/PageTimeZone';
import { Button } from '@/components/ui/button';
import type { ScheduleCalendar } from '@/lib/api/schedules';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { cn } from '@/lib/utils/cn';
import { SchedulesDegradedNotice } from './SchedulesDegradedNotice';
import { CalendarDayList, CalendarMonthTable, CalendarWeekTable } from './SchedulesCalendarGrid';
import {
    calendarWindow,
    chipsByDay,
    shownWeeks,
    stepDay,
    todayIn,
    type CalendarChip,
} from './schedule-calendar.shared';
import { hasActiveFilters, type SchedulesFilterState } from './schedules-filters.shared';
import type { CalendarSpan, SchedulesLayout } from './schedules-layout.shared';
import { useCalendarTimeText } from './use-calendar-time-text';
import { useScheduleCalendar } from './use-schedule-calendar';

const SPANS: readonly CalendarSpan[] = ['week', 'month'];
/** Seven columns need this much. Below it the days stand one below the other. */
const WIDE_SCREEN = '(min-width: 768px)';

/**
 * The schedules as a week or a month: what runs when, and what became of the
 * times that are past. It reads its own data, so it loads and fails without
 * touching the list.
 */
export function SchedulesCalendarView({
    filters,
    layout,
    onLayoutChange,
    onClearFilters,
}: {
    filters: SchedulesFilterState;
    layout: SchedulesLayout;
    onLayoutChange: (next: SchedulesLayout) => void;
    onClearFilters: () => void;
}) {
    const timeZone = usePageTimeZone();
    const today = todayIn(timeZone);
    const day = layout.day ?? today;
    const { span } = layout;
    const weeks = useMemo(() => shownWeeks(span, day), [span, day]);
    const { from, to } = useMemo(() => calendarWindow(weeks, timeZone), [weeks, timeZone]);
    const { calendar, isLoading, hasFailed, load } = useScheduleCalendar(filters, from, to);
    const goTo = (next: string | null) => onLayoutChange({ ...layout, day: next });

    return (
        <div className="space-y-3" data-testid="schedules-calendar">
            <CalendarBar
                span={span}
                day={day}
                timeZone={timeZone}
                onSpanChange={(next) => onLayoutChange({ ...layout, span: next })}
                onStep={(direction) => goTo(stepDay(span, day, direction))}
                onToday={() => goTo(null)}
            />
            {isLoading && <CalendarLoading />}
            {!isLoading && hasFailed && <CalendarFailed onRetry={() => void load()} />}
            {!isLoading && calendar && (
                <CalendarContent
                    calendar={calendar}
                    span={span}
                    weeks={weeks}
                    day={day}
                    today={today}
                    timeZone={timeZone}
                    onRetry={() => void load()}
                    onJump={(iso) => goTo(todayIn(timeZone, new Date(iso)))}
                    onClearFilters={hasActiveFilters(filters) ? onClearFilters : null}
                />
            )}
        </div>
    );
}

function CalendarBar({
    span,
    day,
    timeZone,
    onSpanChange,
    onStep,
    onToday,
}: {
    span: CalendarSpan;
    day: string;
    timeZone: string | undefined;
    onSpanChange: (span: CalendarSpan) => void;
    onStep: (direction: -1 | 1) => void;
    onToday: () => void;
}) {
    // The same words as the calendar of the runs, which has the same controls.
    const t = useTranslations('dashboard.runsPage');
    const locale = useLocale();
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div
                role="group"
                aria-label={t('granularityLabel')}
                className="inline-flex overflow-hidden rounded-md border border-border dark:border-border-dark"
            >
                {SPANS.map((option) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={span === option}
                        onClick={() => onSpanChange(option)}
                        data-testid={`schedules-calendar-span-${option}`}
                        className={cn(
                            'h-8 px-3 text-xs transition-colors',
                            span === option
                                ? 'bg-primary text-white'
                                : 'text-text-secondary hover:bg-surface-secondary dark:text-text-secondary-dark dark:hover:bg-surface-secondary-dark',
                        )}
                    >
                        {t(`granularity.${option}`)}
                    </button>
                ))}
            </div>
            <div className="inline-flex items-center gap-1">
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onStep(-1)}
                    aria-label={t('previousWindow')}
                    data-testid="schedules-calendar-previous"
                >
                    <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
                </Button>
                <h3
                    className="min-w-40 text-center text-sm font-medium text-text dark:text-text-dark"
                    aria-live="polite"
                    data-testid="schedules-calendar-label"
                >
                    {formatWindowLabel({ granularity: span, anchorDate: day }, locale)}
                </h3>
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onStep(1)}
                    aria-label={t('nextWindow')}
                    data-testid="schedules-calendar-next"
                >
                    <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
                </Button>
            </div>
            <Button
                variant="ghost"
                size="sm"
                className="border border-border dark:border-border-dark"
                onClick={onToday}
                data-testid="schedules-calendar-today"
            >
                {t('today')}
            </Button>
            {timeZone && (
                <p className="text-[11px] text-text-muted dark:text-text-muted-dark">
                    {t('timezoneNote', { timezone: timeZone })}
                </p>
            )}
        </div>
    );
}

function CalendarLoading() {
    const t = useTranslations('dashboard.schedules.calendar');
    return (
        <div
            role="status"
            data-testid="schedules-calendar-loading"
            className="flex items-center justify-center gap-2 py-12 text-sm text-text-muted dark:text-text-muted-dark"
        >
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
            {t('loading')}
        </div>
    );
}

function CalendarFailed({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('dashboard.schedules');
    return (
        <div
            role="alert"
            data-testid="schedules-calendar-failed"
            className="flex flex-col items-center justify-center py-12 text-center"
        >
            <h4 className="text-sm font-semibold text-text dark:text-text-dark">
                {t('calendar.failedTitle')}
            </h4>
            <p className="mt-1 max-w-md text-xs text-text-muted dark:text-text-muted-dark">
                {t('calendar.failedBody')}
            </p>
            <button
                type="button"
                onClick={onRetry}
                className="mt-3 text-xs font-medium text-primary hover:underline"
            >
                {t('retry')}
            </button>
        </div>
    );
}

interface CalendarContentProps {
    calendar: ScheduleCalendar;
    span: CalendarSpan;
    weeks: string[][];
    day: string;
    today: string;
    timeZone: string | undefined;
    onRetry: () => void;
    onJump: (iso: string) => void;
    onClearFilters: (() => void) | null;
}

function CalendarContent(props: CalendarContentProps) {
    const { calendar, span, timeZone, onRetry } = props;
    const t = useTranslations('dashboard.schedules.calendar');
    const chips = useMemo(() => chipsByDay(calendar, span, timeZone), [calendar, span, timeZone]);
    const isEmpty = chips.size === 0;
    return (
        <>
            <SchedulesDegradedNotice
                sources={calendar.degradedSources}
                detail={t('degraded')}
                onRetry={onRetry}
            />
            {isEmpty ? <CalendarEmpty {...props} /> : <CalendarGrid {...props} chips={chips} />}
            <CalendarNotes calendar={calendar} />
        </>
    );
}

function CalendarGrid({
    span,
    weeks,
    day,
    today,
    chips,
}: CalendarContentProps & { chips: Map<string, CalendarChip[]> }) {
    const isWide = useMediaQuery(WIDE_SCREEN);
    if (!isWide) return <CalendarDayList weeks={weeks} chips={chips} today={today} />;
    if (span === 'week') return <CalendarWeekTable weeks={weeks} chips={chips} today={today} />;
    const month = day.slice(0, 7);
    return <CalendarMonthTable weeks={weeks} chips={chips} today={today} month={month} />;
}

function CalendarEmpty({ calendar, span, onJump, onClearFilters }: CalendarContentProps) {
    const t = useTranslations('dashboard.schedules');
    const timeText = useCalendarTimeText();
    const { nextRunAt } = calendar;
    return (
        <div
            data-testid="schedules-calendar-empty"
            className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-4 py-12 text-center dark:border-border-dark"
        >
            <CalendarX
                className="mb-3 h-6 w-6 text-text-muted dark:text-text-muted-dark"
                aria-hidden="true"
            />
            <h4 className="text-sm font-semibold text-text dark:text-text-dark">
                {t(span === 'week' ? 'calendar.emptyWeek' : 'calendar.emptyMonth')}
            </h4>
            <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark">
                {nextRunAt
                    ? t('calendar.nextAt', { when: timeText.dayAndTime(nextRunAt) })
                    : t('calendar.nothingNext')}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-4 text-xs font-medium text-primary">
                {nextRunAt && (
                    <button
                        type="button"
                        onClick={() => onJump(nextRunAt)}
                        data-testid="schedules-calendar-jump"
                        className="hover:underline"
                    >
                        {t('calendar.jump')}
                    </button>
                )}
                {onClearFilters && (
                    <button type="button" onClick={onClearFilters} className="hover:underline">
                        {t('filters.clear')}
                    </button>
                )}
            </div>
        </div>
    );
}

/** What the calendar cannot draw, so that nobody looks for it in vain. */
function CalendarNotes({ calendar }: { calendar: ScheduleCalendar }) {
    const t = useTranslations('dashboard.schedules.calendar');
    const locale = useLocale();
    const cutIds = new Set(calendar.truncated.map((entry) => entry.scheduleId));
    const cutNames = calendar.schedules
        .filter((schedule) => cutIds.has(schedule.id))
        .map((schedule) => schedule.name);
    const names = new Intl.ListFormat(locale, { type: 'conjunction' }).format(cutNames);
    return (
        <div className="space-y-1 text-xs text-text-muted dark:text-text-muted-dark">
            {cutNames.length > 0 && (
                <p role="status" data-testid="schedules-calendar-cut">
                    {t('cut', { names })}
                </p>
            )}
            {calendar.eventDriven > 0 && <p>{t('eventDriven', { count: calendar.eventDriven })}</p>}
        </div>
    );
}
