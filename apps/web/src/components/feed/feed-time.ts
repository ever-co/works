import { wallClock } from '@/lib/tasks/recurrence-ends-at.shared';

/**
 * Live Feed relative timestamps: `just now`, `4m ago`, `2h ago`,
 * `Yesterday 18:04`, a weekday within the last week, then a date. Pure, so
 * the boundaries are testable; the words come from translations.
 */
export type FeedRelativeTime =
    | { kind: 'justNow' }
    | { kind: 'minutesAgo'; count: number }
    | { kind: 'hoursAgo'; count: number }
    | { kind: 'yesterdayAt'; time: string }
    | { kind: 'withinWeek'; weekday: string; time: string }
    | { kind: 'absolute'; date: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Whole calendar days of the zone from `earlier` to `later` (0 = same day). Built
 * from the clock of the zone rather than elapsed time, because a local day is
 * 23 or 25 hours long across a daylight-saving change.
 */
function calendarDaysBetween(earlier: Date, later: Date, timeZone: string | undefined): number {
    const day = (date: Date) => Math.floor(wallClock(date, timeZone) / DAY);
    return day(later) - day(earlier);
}

export function describeFeedTime(
    iso: string,
    now: Date,
    locale: string,
    timeZone?: string,
): FeedRelativeTime {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return { kind: 'justNow' };
    const elapsed = Math.max(0, now.getTime() - at.getTime());

    if (elapsed < MINUTE) return { kind: 'justNow' };
    if (elapsed < HOUR) return { kind: 'minutesAgo', count: Math.floor(elapsed / MINUTE) };

    const daysAgo = calendarDaysBetween(at, now, timeZone);
    const time = new Intl.DateTimeFormat(locale, {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
    }).format(at);
    if (daysAgo <= 0) {
        return { kind: 'hoursAgo', count: Math.max(1, Math.floor(elapsed / HOUR)) };
    }
    if (daysAgo === 1) return { kind: 'yesterdayAt', time };
    if (daysAgo < 7) {
        const weekday = new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long' }).format(at);
        return { kind: 'withinWeek', weekday, time };
    }
    return {
        kind: 'absolute',
        date: new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'medium' }).format(at),
    };
}

type AwayUnit = 'day' | 'hour' | 'minute';

/** How long somebody was away, in its two largest units: `2 days, 15 hours`. */
export function formatAwayDuration(ms: number, locale: string): string {
    const minutes = Math.max(1, Math.floor(ms / MINUTE));
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const largest: Array<[number, AwayUnit]> =
        days > 0
            ? [
                  [days, 'day'],
                  [hours % 24, 'hour'],
              ]
            : [
                  [hours, 'hour'],
                  [minutes % 60, 'minute'],
              ];
    const parts = largest
        .filter(([value]) => value > 0)
        .map(([value, unit]) => formatUnit(value, unit, locale));
    return new Intl.ListFormat(locale, { type: 'unit', style: 'long' }).format(parts);
}

function formatUnit(value: number, unit: AwayUnit, locale: string): string {
    const format = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' });
    return format.format(value);
}
