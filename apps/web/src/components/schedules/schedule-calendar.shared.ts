import type {
    ScheduleCalendar,
    ScheduleCalendarEntry,
    ScheduleOccurrence,
    ScheduleOccurrenceOutcome,
} from '@/lib/api/schedules';
import { dateInputOf, dateTimeInputOf, instantOfInput } from '@/lib/zoned-input';
import type { CalendarSpan } from './schedules-layout.shared';

const DAY_MS = 86_400_000;
const DAYS_IN_WEEK = 7;

/** A schedule with more times than this on a day gets one chip for the whole day. */
export const MAX_TIMES_BY_HOUR = 12;

/** Which outcome a chip for several times shows: the one a person has to know first. */
const MOST_TELLING_FIRST: readonly ScheduleOccurrenceOutcome[] = [
    'failed',
    'did-not-run',
    'running',
    'ran',
    'unknown',
    'upcoming',
    'paused',
];

/** One chip: one time of a schedule, or all its times of a day when there are too many. */
export interface CalendarChip {
    key: string;
    schedule: ScheduleCalendarEntry;
    /** In the order they happen, never empty. */
    times: ScheduleOccurrence[];
    outcome: ScheduleOccurrenceOutcome;
    /** The hour of the day of a single time. Null for a chip that stands for a whole day. */
    hour: number | null;
}

// Days are `YYYY-MM-DD` and counted in UTC, so no zone and no clock change can shift them.
function toDate(day: string): Date {
    return new Date(`${day}T00:00:00.000Z`);
}

function toDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

export function addDays(day: string, count: number): string {
    return toDay(new Date(toDate(day).getTime() + count * DAY_MS));
}

export function todayIn(timeZone: string | undefined, now: Date = new Date()): string {
    return dateInputOf(now.toISOString(), timeZone);
}

export function mondayOf(day: string): string {
    const daysSinceMonday = (toDate(day).getUTCDay() + 6) % DAYS_IN_WEEK;
    return addDays(day, -daysSinceMonday);
}

function firstOfMonth(day: string, monthsLater = 0): string {
    const date = toDate(day);
    return toDay(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthsLater, 1)));
}

/** The days on screen, in whole weeks from Monday. A month brings the days around it along. */
export function shownWeeks(span: CalendarSpan, day: string): string[][] {
    const isMonth = span === 'month';
    const first = isMonth ? mondayOf(firstOfMonth(day)) : mondayOf(day);
    const end = isMonth ? firstOfMonth(day, 1) : addDays(first, DAYS_IN_WEEK);
    const weeks: string[][] = [];
    for (let monday = first; monday < end; monday = addDays(monday, DAYS_IN_WEEK)) {
        weeks.push(Array.from({ length: DAYS_IN_WEEK }, (_, index) => addDays(monday, index)));
    }
    return weeks;
}

/** A day in the week or month before (-1) or after (1). */
export function stepDay(span: CalendarSpan, day: string, direction: -1 | 1): string {
    if (span === 'month') return firstOfMonth(day, direction);
    return addDays(mondayOf(day), direction * DAYS_IN_WEEK);
}

/** The instants the shown days start and end at, in the zone of the page. */
export function calendarWindow(
    weeks: string[][],
    timeZone: string | undefined,
): { from: string; to: string } {
    const days = weeks.flat();
    const startOf = (day: string) => {
        const start = instantOfInput(`${day}T00:00`, timeZone) ?? toDate(day);
        return start.toISOString();
    };
    return { from: startOf(days[0]), to: startOf(addDays(days[days.length - 1], 1)) };
}

export function tellingOutcome(times: ScheduleOccurrence[]): ScheduleOccurrenceOutcome {
    const outcomes = new Set(times.map((time) => time.outcome));
    return MOST_TELLING_FIRST.find((outcome) => outcomes.has(outcome)) ?? 'unknown';
}

/** How often each outcome happened among the times of a chip, the most telling one first. */
export function countOutcomes(
    times: ScheduleOccurrence[],
): Array<{ outcome: ScheduleOccurrenceOutcome; count: number }> {
    return MOST_TELLING_FIRST.map((outcome) => ({
        outcome,
        count: times.filter((time) => time.outcome === outcome).length,
    })).filter((entry) => entry.count > 0);
}

/**
 * The chips of each day. In a week a schedule gets one chip for each of its
 * times, unless it runs so often that they would bury everything else. A month
 * has room for one chip per schedule and day.
 */
export function chipsByDay(
    calendar: ScheduleCalendar,
    span: CalendarSpan,
    timeZone: string | undefined,
): Map<string, CalendarChip[]> {
    const mostPerDay = span === 'month' ? 1 : MAX_TIMES_BY_HOUR;
    const schedules = new Map(calendar.schedules.map((schedule) => [schedule.id, schedule]));
    const days = new Map<string, CalendarChip[]>();
    for (const [scheduleId, timesByDay] of timesByScheduleAndDay(calendar, timeZone)) {
        const schedule = schedules.get(scheduleId);
        if (!schedule) continue;
        const busiest = Math.max(...[...timesByDay.values()].map((times) => times.length));
        const isFrequent = busiest > mostPerDay;
        for (const [day, times] of timesByDay) {
            const chips = isFrequent
                ? [wholeDayChip(schedule, day, times)]
                : times.map((time) => singleChip(schedule, time, timeZone));
            days.set(day, [...(days.get(day) ?? []), ...chips]);
        }
    }
    for (const chips of days.values()) chips.sort(byFirstTime);
    return days;
}

function timesByScheduleAndDay(
    calendar: ScheduleCalendar,
    timeZone: string | undefined,
): Map<string, Map<string, ScheduleOccurrence[]>> {
    const result = new Map<string, Map<string, ScheduleOccurrence[]>>();
    for (const time of calendar.occurrences) {
        const day = dateInputOf(time.expectedAt, timeZone);
        const days = result.get(time.scheduleId) ?? new Map<string, ScheduleOccurrence[]>();
        const times = days.get(day) ?? [];
        times.push(time);
        days.set(day, times);
        result.set(time.scheduleId, days);
    }
    return result;
}

function singleChip(
    schedule: ScheduleCalendarEntry,
    time: ScheduleOccurrence,
    timeZone: string | undefined,
): CalendarChip {
    const hour = Number(dateTimeInputOf(time.expectedAt, timeZone).slice(11, 13));
    const key = `${schedule.id} ${time.expectedAt}`;
    return { key, schedule, times: [time], outcome: time.outcome, hour };
}

function wholeDayChip(
    schedule: ScheduleCalendarEntry,
    day: string,
    times: ScheduleOccurrence[],
): CalendarChip {
    const key = `${schedule.id} ${day}`;
    return { key, schedule, times, outcome: tellingOutcome(times), hour: null };
}

function byFirstTime(a: CalendarChip, b: CalendarChip): number {
    const byTime = a.times[0].expectedAt.localeCompare(b.times[0].expectedAt);
    return byTime || a.schedule.name.localeCompare(b.schedule.name);
}

/**
 * The chips to show when only some fit: what failed or did not run is never the
 * part that is folded away. They keep the order of the day.
 */
export function chipsThatFit(chips: CalendarChip[], limit: number): CalendarChip[] {
    if (chips.length <= limit) return chips;
    const rank = (chip: CalendarChip) => {
        const needsAttention = chip.outcome === 'failed' || chip.outcome === 'did-not-run';
        return needsAttention ? 0 : 1;
    };
    const picked = [...chips].sort((a, b) => rank(a) - rank(b)).slice(0, limit);
    const isPicked = new Set(picked);
    return chips.filter((chip) => isPicked.has(chip));
}
