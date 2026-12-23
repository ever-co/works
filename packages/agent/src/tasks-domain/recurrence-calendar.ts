import { Frequency, type RRule } from 'rrule';

/**
 * Tasks feature: the days a repeat rule allows.
 *
 * Reads BYMONTH, BYWEEKNO, BYYEARDAY, BYMONTHDAY, BYDAY and BYEASTER the way
 * the `rrule` package does. A day is a number of days since 1970-01-01, a day
 * of the year counts from 0, and a weekday is 0 (Monday) to 6 (Sunday).
 */

export type RuleOptions = RRule['options'];

export const DAYS_PER_WEEK = 7;

/** The years, months, weeks and days after which the calendar repeats. */
export const CALENDAR_CYCLE = { years: 400, months: 4_800, weeks: 20_871, days: 146_097 };

const DAY_MS = 86_400_000;

export class RuleCalendar {
    private readonly daysByKind = new Map<string, boolean[]>();
    private year: number | null = null;
    private days: boolean[] = [];

    constructor(private readonly options: RuleOptions) {}

    /** Whether any year has a day the rule allows. Easter does not repeat with the calendar. */
    hasDays(): boolean {
        if (isPresent(this.options.byeaster)) {
            return true;
        }
        const firstYear = this.options.dtstart.getUTCFullYear();
        for (let year = firstYear; year < firstYear + CALENDAR_CYCLE.years; year += 1) {
            if (this.allowedDays(year).includes(true)) {
                return true;
            }
        }
        return false;
    }

    /** `dayOfYear` may lie in the next year, for a week that begins in this one. */
    allows(year: number, dayOfYear: number): boolean {
        if (year !== this.year) {
            this.year = year;
            this.days = this.allowedDays(year);
        }
        return this.days[dayOfYear] ?? false;
    }

    /** Years of the same kind have the same days, so few of them are ever worked out. */
    private allowedDays(year: number): boolean[] {
        const { byeaster } = this.options;
        if (isPresent(byeaster)) {
            return this.easterOnly(year, easterDay(year) + byeaster);
        }
        const lengths = [year - 1, year, year + 1].map(yearLength);
        const kind = [weekdayOf(firstDayOf(year)), ...lengths].join();
        const known = this.daysByKind.get(kind);
        if (known) {
            return known;
        }
        const length = yearLength(year) + DAYS_PER_WEEK;
        const days = Array.from({ length }, (_, dayOfYear) => this.isAllowed(year, dayOfYear));
        this.daysByKind.set(kind, days);
        return days;
    }

    private easterOnly(year: number, easter: number): boolean[] {
        const days: boolean[] = [];
        if (easter >= 0) {
            days[easter] = this.isAllowed(year, easter);
        }
        return days;
    }

    private isAllowed(year: number, dayOfYear: number): boolean {
        const { bymonth, byweekday, byyearday } = this.options;
        const day = firstDayOf(year) + dayOfYear;
        const date = new Date(day * DAY_MS);
        const ownYear = date.getUTCFullYear();
        const dayOfOwnYear = day - firstDayOf(ownYear);
        return (
            isListed(bymonth, date.getUTCMonth() + 1) &&
            isListed(byweekday, weekdayOf(day)) &&
            isPlaceListed(byyearday, dayOfOwnYear, yearLength(ownYear)) &&
            this.isMonthDayListed(date) &&
            this.isNumberedWeekdayListed(date, dayOfOwnYear) &&
            this.isWeekListed(year, dayOfYear)
        );
    }

    /** BYMONTHDAY, which `rrule` keeps in two lists: from the start and from the end of the month. */
    private isMonthDayListed(date: Date): boolean {
        const { bymonthday, bynmonthday } = this.options;
        if (isEmpty(bymonthday) && isEmpty(bynmonthday)) {
            return true;
        }
        const monthDay = date.getUTCDate();
        const fromEnd = monthDay - monthLength(date) - 1;
        return bymonthday.includes(monthDay) || bynmonthday.includes(fromEnd);
    }

    /** BYDAY with a number: the second Tuesday or the last Friday, of the month or of the year. */
    private isNumberedWeekdayListed(date: Date, dayOfYear: number): boolean {
        const { freq, bymonth } = this.options;
        const numbered = numberedWeekdays(this.options);
        if (isEmpty(numbered)) {
            return true;
        }
        const isInMonth = freq === Frequency.MONTHLY || !isEmpty(bymonth);
        const place = isInMonth ? date.getUTCDate() - 1 : dayOfYear;
        const length = isInMonth ? monthLength(date) : yearLength(date.getUTCFullYear());
        const fromStart = Math.floor(place / DAYS_PER_WEEK) + 1;
        const fromEnd = -Math.floor((length - 1 - place) / DAYS_PER_WEEK) - 1;
        const weekday = weekdayOf(date.getTime() / DAY_MS);
        return numbered.some(([listedWeekday, number]) => {
            const isListedNumber = number === fromStart || number === fromEnd;
            return listedWeekday === weekday && isListedNumber;
        });
    }

    private isWeekListed(year: number, dayOfYear: number): boolean {
        const { byweekno, wkst } = this.options;
        if (isEmpty(byweekno)) {
            return true;
        }
        const firstWeek = firstWeekStart(year, wkst);
        const nextFirstWeek = yearLength(year) + firstWeekStart(year + 1, wkst);
        const weeks = (nextFirstWeek - firstWeek) / DAYS_PER_WEEK;
        const week = Math.floor((dayOfYear - firstWeek) / DAYS_PER_WEEK) + 1;
        if (week < 1) {
            return byweekno.includes(-1) || byweekno.includes(weeksOfYearBefore(year, wkst));
        }
        if (week > weeks) {
            return byweekno.includes(1);
        }
        return isPlaceListed(byweekno, week - 1, weeks);
    }
}

export function isPresent<T>(value: T | null | undefined): value is T {
    return value !== null && value !== undefined;
}

export function isEmpty(list: readonly unknown[] | null | undefined): boolean {
    return !isPresent(list) || list.length === 0;
}

/** A rule without the list allows every value. */
export function isListed(list: number[] | null | undefined, value: number): boolean {
    return isEmpty(list) || list.includes(value);
}

/** The same for a place counted from 0: the list has it from 1 or, counted from the end, from -1. */
function isPlaceListed(list: number[] | null | undefined, place: number, length: number): boolean {
    return isEmpty(list) || list.includes(place + 1) || list.includes(place - length);
}

/** [weekday, number] of each BYDAY entry with a number. The types of `rrule` do not name this list. */
function numberedWeekdays(options: RuleOptions): [number, number][] {
    const { bynweekday } = options as RuleOptions & { bynweekday: [number, number][] | null };
    return bynweekday ?? [];
}

/** The day of the year week 1 begins on: the first week with four days or more in the year. */
function firstWeekStart(year: number, wkst: number): number {
    const firstWkst = modulo(wkst - weekdayOf(firstDayOf(year)), DAYS_PER_WEEK);
    return firstWkst >= 4 ? firstWkst - DAYS_PER_WEEK : firstWkst;
}

/** The number `rrule` gives the last week of the year before. It can take the length of this year for it. */
function weeksOfYearBefore(year: number, wkst: number): number {
    const beginsEarly = firstWeekStart(year - 1, wkst) < 0;
    const countedYear = beginsEarly ? year - 1 : year;
    const days = yearLength(countedYear) - firstWeekStart(countedYear, wkst);
    return 52 + Math.floor((days % DAYS_PER_WEEK) / 4);
}

/** Easter Sunday as a day of the year (the Gregorian computus). */
function easterDay(year: number): number {
    const century = Math.floor(year / 100);
    const yearOfCentury = year % 100;
    const moonCycle = year % 19;
    const lunarShift = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
    const leapCenturies = Math.floor(century / 4);
    const fullMoon = (19 * moonCycle + century - leapCenturies - lunarShift + 15) % 30;
    const leapDays = 2 * (century % 4) + 2 * Math.floor(yearOfCentury / 4) - (yearOfCentury % 4);
    const toSunday = (32 + leapDays - fullMoon) % 7;
    const correction = Math.floor((moonCycle + 11 * fullMoon + 22 * toSunday) / 451);
    const daysAfterMarch22 = fullMoon + toSunday - 7 * correction;
    return monthStart(year, 2) + 21 + daysAfterMarch22;
}

export function firstDayOf(year: number): number {
    return Date.UTC(year, 0, 1) / DAY_MS;
}

/** The first day of a month (0 to 12) as a day of the year. */
export function monthStart(year: number, month: number): number {
    return Date.UTC(year, month, 1) / DAY_MS - firstDayOf(year);
}

export function yearLength(year: number): number {
    return firstDayOf(year + 1) - firstDayOf(year);
}

function monthLength(date: Date): number {
    const month = date.getUTCMonth();
    const year = date.getUTCFullYear();
    return monthStart(year, month + 1) - monthStart(year, month);
}

/** NaN for a day no Date can hold. */
export function yearOf(day: number): number {
    return new Date(day * DAY_MS).getUTCFullYear();
}

export function weekdayOf(day: number): number {
    return modulo(day + 3, DAYS_PER_WEEK);
}

export function modulo(value: number, divisor: number): number {
    return ((value % divisor) + divisor) % divisor;
}
