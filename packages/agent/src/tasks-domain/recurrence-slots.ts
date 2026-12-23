import { Frequency, RRule } from 'rrule';
import {
    CALENDAR_CYCLE,
    DAYS_PER_WEEK,
    RuleCalendar,
    type RuleOptions,
    firstDayOf,
    isEmpty,
    isListed,
    isPresent,
    modulo,
    monthStart,
    weekdayOf,
    yearLength,
    yearOf,
} from './recurrence-calendar';
import { type ClockStop, RuleClock } from './recurrence-clock';

/**
 * Tasks feature: the slots of a repeat rule, one after the other.
 *
 * The `rrule` package reads the rule, this file walks it: the same slots in
 * the same order as `rrule` gives them. The walk has an end. The calendar
 * repeats after 400 years, so a rule without a slot in all the different
 * periods it can reach has none later.
 *
 * Times are seconds since 1970-01-01, times of day are seconds since midnight.
 */

/** Days a rule looks at together: a year, a month, a week or a single day. */
interface Period {
    days: number[];
    times: TimesOfDay;
    /** BYSETPOS, where it picks among all slots of the period. */
    positions: number[] | null;
}

/** The times of day a rule runs at, in the order it gives them. */
interface TimesOfDay {
    list: number[];
    earliest: number;
    latest: number;
}

/** The days `from` to `to` (not included) of a year. */
interface DayRange {
    year: number;
    from: number;
    to: number;
}

/** What a rule does on a day it enters at one second of the day. */
interface DayPlan {
    times: TimesOfDay;
    /** Its first stop on a later day. */
    next: ClockStop | null;
    /**
     * The same on a day the calendar does not allow: the rule passes over the
     * rest of it. Some lists leave no stop to find that way. From such a day
     * on every stop is counted.
     */
    nextWhenPassedOver: ClockStop | null;
}

const DAY_SECONDS = 86_400;

/** The last year `rrule` looks at. */
const LAST_YEAR = 9999;

/** From a time of day this late on, no Date can hold the slot of a day in the last year. */
const LATEST_TIME = 8_640_000_000_000 - Date.UTC(LAST_YEAR + 1, 0, 1) / 1000;

/** A zone moves a slot by less than this. */
const ZONE_MARGIN_SECONDS = 2 * DAY_SECONDS;

/** No zone changes its clock within a quarter of an hour. */
const ZONE_STEP_SECONDS = 900;

/**
 * The first slot of `rule` strictly after `cursor`, like `rule.after(cursor)`.
 * One finder serves one walk: a cursor is never earlier than the one before.
 */
export function createSlotFinder(rule: RRule) {
    let slots: Generator<Date> | null = null;
    let slot: Date | null = null;
    return (cursor: Date): Date | null => {
        slots ??= ruleSlots(rule.options, cursor);
        while (!slot || slot.getTime() <= cursor.getTime()) {
            const result = slots.next();
            if (result.done) {
                return null;
            }
            slot = result.value;
        }
        return slot;
    };
}

/** The slots of a rule, without the ones that are over at `searchFrom`. */
function* ruleSlots(options: RuleOptions, searchFrom: Date): Generator<Date> {
    const until = lastSecond(options.until);
    const shiftOf = createZoneShift(options.tzid);
    let searchStart = toSeconds(searchFrom);
    if (options.tzid) {
        searchStart -= ZONE_MARGIN_SECONDS;
    }
    for (const slot of slotsFromStart(options, searchStart)) {
        if (slot > until) {
            return;
        }
        if (slot >= searchStart) {
            yield new Date((slot + shiftOf(slot)) * 1000);
        }
    }
}

/** COUNT slots from the start of the rule on. The ones of a period over at `searchStart` are only counted. */
function* slotsFromStart(options: RuleOptions, searchStart: number): Generator<number> {
    const start = toSeconds(options.dtstart);
    let slotsLeft = slotLimit(options.count);
    if (slotsLeft === 0 || options.interval === 0) {
        return;
    }
    for (const period of rulePeriods(options)) {
        const lastSlot = lastSlotOf(period);
        if (lastSlot < start) {
            continue;
        }
        if (lastSlot < searchStart) {
            slotsLeft = slotsAfterPeriod(slotsLeft, period, start);
        } else {
            for (const slot of slotsSince(period, start)) {
                yield slot;
                slotsLeft -= 1;
                if (slotsLeft === 0) {
                    return;
                }
            }
        }
        if (slotsLeft <= 0) {
            return;
        }
    }
}

function slotsAfterPeriod(slotsLeft: number, period: Period, start: number): number {
    if (slotsLeft === Infinity) {
        return Infinity;
    }
    return slotsLeft - countSlots(period, start);
}

function lastSecond(until: Date | null): number {
    if (!until) {
        return Infinity;
    }
    return toSeconds(until);
}

/** COUNT as `rrule` counts it down: a negative one never runs out, a word is used up at once. */
function slotLimit(count: number | null | undefined): number {
    if (!isPresent(count)) {
        return Infinity;
    }
    if (Number.isNaN(Number(count))) {
        return 1;
    }
    const isLimit = Number.isInteger(count) && count >= 0;
    if (!isLimit) {
        return Infinity;
    }
    return count;
}

/** The periods with at least one slot. */
function* rulePeriods(options: RuleOptions): Generator<Period> {
    const calendar = new RuleCalendar(options);
    if (!calendar.hasDays()) {
        return;
    }
    const looksAtSingleDays = options.freq >= Frequency.DAILY;
    if (looksAtSingleDays) {
        yield* singleDays(options, calendar);
        return;
    }
    yield* longerPeriods(options, calendar);
}

function* longerPeriods(options: RuleOptions, calendar: RuleCalendar): Generator<Period> {
    let positions: number[] | null = options.bysetpos;
    let listed = listedTimes(options);
    if (isEmpty(options.bysetpos)) {
        positions = null;
        listed = listed.filter(isSlot);
    }
    const times = summarize(listed);
    const periodsInCycle = cycleLength(options);
    let withoutSlot = 0;
    for (const { year, from, to } of dayRanges(options)) {
        const yearStart = firstDayOf(year);
        const days: number[] = [];
        for (let dayOfYear = from; dayOfYear < to; dayOfYear += 1) {
            if (calendar.allows(year, dayOfYear)) {
                days.push(yearStart + dayOfYear);
            }
        }
        const period = { days, times, positions };
        if (hasSlots(period)) {
            withoutSlot = 0;
            yield period;
            continue;
        }
        withoutSlot += 1;
        if (withoutSlot > periodsInCycle) {
            return;
        }
    }
}

/** How many periods it takes to see all the different ones. Easter does not repeat with the calendar. */
function cycleLength({ freq, byeaster }: RuleOptions): number {
    if (isPresent(byeaster)) {
        return Infinity;
    }
    if (freq === Frequency.YEARLY) {
        return CALENDAR_CYCLE.years;
    }
    if (freq === Frequency.MONTHLY) {
        return CALENDAR_CYCLE.months;
    }
    return CALENDAR_CYCLE.weeks;
}

/** Every INTERVAL-th year, month or week, from the one the rule starts in. */
function dayRanges(options: RuleOptions): Generator<DayRange> {
    if (options.freq === Frequency.YEARLY) {
        return years(options);
    }
    if (options.freq === Frequency.MONTHLY) {
        return months(options);
    }
    return weeks(options);
}

function* years(options: RuleOptions): Generator<DayRange> {
    const interval = wholeInterval(options);
    for (let year = options.dtstart.getUTCFullYear(); year <= LAST_YEAR; year += interval) {
        yield { year, from: 0, to: yearLength(year) };
    }
}

function* months(options: RuleOptions): Generator<DayRange> {
    const interval = wholeInterval(options);
    let year = options.dtstart.getUTCFullYear();
    let month = options.dtstart.getUTCMonth();
    while (year <= LAST_YEAR) {
        yield { year, from: monthStart(year, month), to: monthStart(year, month + 1) };
        month += interval;
        year += Math.floor(month / 12);
        month %= 12;
    }
}

/** The first week counts from the day the rule starts on, the others are whole. */
function* weeks(options: RuleOptions): Generator<DayRange> {
    const interval = wholeInterval(options);
    let day = Math.floor(toSeconds(options.dtstart) / DAY_SECONDS);
    let year = yearOf(day);
    while (year <= LAST_YEAR) {
        const daysIntoWeek = modulo(weekdayOf(day) - options.wkst, DAYS_PER_WEEK);
        const from = day - firstDayOf(year);
        yield { year, from, to: from + DAYS_PER_WEEK - daysIntoWeek };
        day += interval * DAYS_PER_WEEK - daysIntoWeek;
        year = yearOf(day);
    }
}

/** The days a daily, hourly or finer rule stops on. */
function* singleDays(options: RuleOptions, calendar: RuleCalendar): Generator<Period> {
    const plans = new DayPlans(options);
    const start = toSeconds(options.dtstart);
    let day = Math.floor(start / DAY_SECONDS);
    let enteredAt = start - day * DAY_SECONDS;
    const years = new YearCursor(options.dtstart.getUTCFullYear());
    let countsEveryStop = false;
    let withoutSlot = 0;
    while (years.reach(day)) {
        const plan = plans.at(enteredAt);
        const isAllowed = calendar.allows(years.year, day - years.start);
        withoutSlot += 1;
        if (isAllowed && plan.times.list.length > 0) {
            withoutSlot = 0;
            yield { days: [day], times: plan.times, positions: null };
        }
        if (!isAllowed && !plan.nextWhenPassedOver) {
            countsEveryStop = true;
        }
        let next = plan.next;
        if (!isAllowed && !countsEveryStop) {
            next = plan.nextWhenPassedOver;
        }
        if (!next || withoutSlot > plans.differentDays(countsEveryStop)) {
            return;
        }
        day += next.days;
        enteredAt = next.second;
    }
}

/** The year of a day that only moves forward. */
class YearCursor {
    start: number;
    private nextStart: number;

    constructor(public year: number) {
        this.start = firstDayOf(year);
        this.nextStart = firstDayOf(year + 1);
    }

    /** False for a day after the last year. */
    reach(day: number): boolean {
        while (day >= this.nextStart && this.year <= LAST_YEAR) {
            this.year += 1;
            this.start = this.nextStart;
            this.nextStart = firstDayOf(this.year + 1);
        }
        return this.year <= LAST_YEAR;
    }
}

/** What a rule does on a day, by the second it enters it. */
class DayPlans {
    private readonly plans = new Map<number, DayPlan>();
    private readonly options: RuleOptions;

    constructor(options: RuleOptions) {
        this.options = options;
    }

    at(enteredAt: number): DayPlan {
        let plan = this.plans.get(enteredAt);
        if (!plan) {
            plan = planDay(this.options, enteredAt);
            this.plans.set(enteredAt, plan);
        }
        return plan;
    }

    /**
     * How many days it takes to see all the different ones. All that follows
     * depends on the day of the calendar and on when the rule enters it. A
     * rule that came to count every stop did not do so on its first days.
     */
    differentDays(countsEveryStop: boolean): number {
        const days = CALENDAR_CYCLE.days * this.plans.size;
        if (countsEveryStop) {
            return 2 * days;
        }
        return days;
    }
}

function planDay(options: RuleOptions, enteredAt: number): DayPlan {
    const interval = wholeInterval(options);
    if (options.freq === Frequency.DAILY) {
        const times = summarize(pickedTimes(options, listedTimes(options)));
        const next = { days: interval, second: enteredAt };
        return { times, next, nextWhenPassedOver: next };
    }
    const times = [...pickedTimes(options, timesOfStop(options, enteredAt))];
    if (interval === Infinity) {
        return { times: summarize(times), next: null, nextWhenPassedOver: null };
    }
    const clock = new RuleClock(options, enteredAt);
    let next = clock.nextStop();
    while (next?.days === 0) {
        times.push(...pickedTimes(options, timesOfStop(options, next.second)));
        next = clock.nextStop();
    }
    const nextWhenPassedOver = new RuleClock(options, enteredAt).nextStopAfterToday();
    return { times: summarize(times), next, nextWhenPassedOver };
}

/** BYHOUR, BYMINUTE and BYSECOND of a daily or longer rule, in the order they are written. */
function listedTimes({ byhour, byminute, bysecond }: RuleOptions): number[] {
    const times = byhour.flatMap((hour) =>
        byminute.flatMap((minute) => bysecond.map((second) => secondOfDay(hour, minute, second))),
    );
    return withoutTooLate(times);
}

/** The times an hourly or finer rule gives where it stops. It can start at a time it does not list. */
function timesOfStop(options: RuleOptions, stop: number): number[] {
    const { freq, byhour, byminute, bysecond } = options;
    const hour = Math.floor(stop / 3600);
    const minute = Math.floor(stop / 60) % 60;
    if (!isListed(byhour, hour)) {
        return [];
    }
    if (freq === Frequency.HOURLY) {
        const times = byminute.flatMap((listedMinute) =>
            bysecond.map((second) => secondOfDay(hour, listedMinute, second)),
        );
        return withoutTooLate(times.sort(ascending));
    }
    if (!isListed(byminute, minute)) {
        return [];
    }
    if (freq === Frequency.MINUTELY) {
        const times = bysecond.map((second) => secondOfDay(hour, minute, second));
        return withoutTooLate(times.sort(ascending));
    }
    if (!isListed(bysecond, stop % 60)) {
        return [];
    }
    return [stop];
}

/** A time that gives no slot is NaN and keeps its place in the list, for BYSETPOS. */
function withoutTooLate(times: number[]): number[] {
    return times.map((time) => {
        if (time < LATEST_TIME) {
            return time;
        }
        return NaN;
    });
}

/** BYSETPOS of a rule that looks at one day or at a part of it. */
function pickedTimes(options: RuleOptions, times: number[]): number[] {
    if (isEmpty(options.bysetpos)) {
        return times.filter(isSlot);
    }
    return pickPositions([0], times, options.bysetpos);
}

/** The slots at `positions` among all `times` on `days`: from 1, or from -1 at the end. */
function pickPositions(days: number[], times: number[], positions: number[]): number[] {
    const picked = positions.map((position) => slotAt(position, days, times));
    // A position without a slot is NaN. It leaves after the sort: `rrule` sorts it with the rest.
    return picked.sort(ascending).filter(isSlot);
}

function slotAt(position: number, days: number[], times: number[]): number {
    let index = position;
    if (position > 0) {
        index -= 1;
    }
    let dayIndex = Math.floor(index / times.length);
    if (dayIndex < 0) {
        // Too far from the end means the first day to `rrule`, too far from the start no day.
        dayIndex = Math.max(days.length + dayIndex, 0);
    }
    const time = times[modulo(index, times.length)];
    return days[dayIndex] * DAY_SECONDS + time;
}

function slotsOf({ days, times, positions }: Period): number[] {
    if (positions) {
        return pickPositions(days, times.list, positions);
    }
    return days.flatMap((day) => times.list.map((time) => day * DAY_SECONDS + time));
}

function slotsSince(period: Period, start: number): number[] {
    return slotsOf(period).filter((slot) => slot >= start);
}

function hasSlots(period: Period): boolean {
    if (period.positions) {
        return slotsOf(period).length > 0;
    }
    return period.days.length > 0 && period.times.list.length > 0;
}

/** How many slots of a period are not before the start of the rule. */
function countSlots(period: Period, start: number): number {
    const { days, times, positions } = period;
    if (positions) {
        return slotsSince(period, start).length;
    }
    if (firstSlotOf(period) >= start) {
        return days.length * times.list.length;
    }
    let count = 0;
    for (const day of days) {
        for (const time of times.list) {
            if (day * DAY_SECONDS + time >= start) {
                count += 1;
            }
        }
    }
    return count;
}

function firstSlotOf({ days, times }: Period): number {
    return days[0] * DAY_SECONDS + times.earliest;
}

function lastSlotOf({ days, times }: Period): number {
    return days[days.length - 1] * DAY_SECONDS + times.latest;
}

function summarize(list: number[]): TimesOfDay {
    let earliest = Infinity;
    let latest = -Infinity;
    for (const time of list.filter(isSlot)) {
        earliest = Math.min(earliest, time);
        latest = Math.max(latest, time);
    }
    return { list, earliest, latest };
}

/** How far `rrule` moves a slot: only that of a rule that names its own zone. */
function createZoneShift(tzid: string | null) {
    const shifts = new Map<number, number>();
    return (slot: number): number => {
        if (!tzid) {
            return 0;
        }
        const step = Math.floor(slot / ZONE_STEP_SECONDS);
        const known = shifts.get(step);
        if (known !== undefined) {
            return known;
        }
        const dtstart = new Date(slot * 1000);
        const single = new RRule({ freq: Frequency.DAILY, count: 1, dtstart, tzid });
        const shift = toSeconds(single.all()[0]) - slot;
        shifts.set(step, shift);
        return shift;
    };
}

/** INTERVAL, or Infinity where it is no number to count with: such a rule has its first period only. */
function wholeInterval({ interval }: RuleOptions): number {
    const isUsable = Number.isInteger(interval) && interval > 0;
    if (!isUsable) {
        return Infinity;
    }
    return interval;
}

function secondOfDay(hour: number, minute: number, second: number): number {
    return (hour * 60 + minute) * 60 + second;
}

function isSlot(seconds: number): boolean {
    return !Number.isNaN(seconds);
}

function toSeconds(date: Date): number {
    return Math.floor(date.getTime() / 1000);
}

function ascending(first: number, second: number): number {
    return first - second;
}
