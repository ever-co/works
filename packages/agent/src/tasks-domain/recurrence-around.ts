import { Frequency, RRule, type Options } from 'rrule';
import {
    cadenceTimeZone,
    computeNextOccurrence,
    computeNextTemplateOccurrence,
    fromFloatingTime,
    toFloatingTime,
} from './recurrence';

export interface OccurrenceAroundContext {
    /** RFC 5545 RRULE, XOR with `cron`. */
    rule?: string | null;
    /** 5-field cron expression, XOR with `rule`. */
    cron?: string | null;
    /** The time is searched strictly after this one. It may lie long before or after now. */
    after: Date;
    /** A time the rule is known to run at (`nextOccurrenceAt`): "every 2 weeks" is counted from it. */
    knownRun?: Date | null;
    timezone?: string | null;
    recurrenceEndsAt?: Date | null;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The frequencies of one length. A month and a year have none, so they are counted in months. */
const PERIOD_MS: Partial<Record<Frequency, number>> = {
    [Frequency.WEEKLY]: 7 * DAY_MS,
    [Frequency.DAILY]: DAY_MS,
    [Frequency.HOURLY]: HOUR_MS,
    [Frequency.MINUTELY]: 60_000,
    [Frequency.SECONDLY]: 1_000,
};

/** A day no month of the cycle has (31 February) ends the search after this many steps. */
const MONTH_STEPS_TRIED = 48;

/**
 * The first time a recurring Task's cadence names strictly after `after`,
 * whether that lies before its stored next run or far behind it. The
 * dispatcher only ever asks for the run after the one that fired; the
 * calendar also asks for last week and for the week in two months.
 *
 * Null when the cadence names none, and when it cannot be known: "every 2
 * weeks" without a known run says nothing about which weeks.
 */
export function computeOccurrenceAround(ctx: OccurrenceAroundContext): Date | null {
    const timezone = ctx.timezone ?? null;
    const recurrenceEndsAt = ctx.recurrenceEndsAt ?? null;
    if (!ctx.rule) {
        const cron = ctx.cron ?? null;
        return computeNextTemplateOccurrence({ cron, from: ctx.after, timezone, recurrenceEndsAt });
    }
    const from = seriesStartBefore(ctx.rule, ctx.after, ctx.knownRun ?? null, timezone);
    if (!from) return null;
    return computeNextOccurrence({
        rule: ctx.rule,
        from,
        now: ctx.after,
        timezone,
        recurrenceEndsAt,
    });
}

/** A run of the same series at least a day before `after`, or null when the series is not known. */
function seriesStartBefore(
    rule: string,
    after: Date,
    knownRun: Date | null,
    timezone: string | null,
): Date | null {
    // A clock change can move a run by an hour or two; a day of margin covers it.
    const target = new Date(after.getTime() - DAY_MS);
    const options = parseRule(rule);
    if (!options) return null;
    if (!knownRun) {
        return standsAlone(options) ? target : null;
    }
    const zone = cadenceTimeZone(timezone) ?? 'UTC';
    const start = toFloatingTime(knownRun, zone);
    const moved = moveBySteps(options, start, toFloatingTime(target, zone));
    return fromFloatingTime(moved, zone);
}

function parseRule(rule: string): Partial<Options> | null {
    try {
        return RRule.parseString(rule);
    } catch {
        return null;
    }
}

/** The rule names its times by itself, so it does not matter where its series began. */
function standsAlone(options: Partial<Options>): boolean {
    const everyPeriod = (options.interval ?? 1) === 1;
    const namesTheTime = options.byhour != null;
    const namesTheDay =
        options.freq === Frequency.DAILY || options.byweekday != null || options.bymonthday != null;
    return everyPeriod && namesTheTime && namesTheDay;
}

/** `start` moved by whole intervals of the rule to the last one at or before `target`. */
function moveBySteps(options: Partial<Options>, start: Date, target: Date): Date {
    const interval = Math.max(1, options.interval ?? 1);
    const periodMs = PERIOD_MS[options.freq];
    if (periodMs) {
        const stepMs = periodMs * interval;
        const steps = Math.floor((target.getTime() - start.getTime()) / stepMs);
        return new Date(start.getTime() + steps * stepMs);
    }
    const monthsPerPeriod = options.freq === Frequency.YEARLY ? 12 : 1;
    return moveByMonths(monthsPerPeriod * interval, start, target);
}

function moveByMonths(monthsPerStep: number, start: Date, target: Date): Date {
    const years = target.getUTCFullYear() - start.getUTCFullYear();
    const months = years * 12 + target.getUTCMonth() - start.getUTCMonth();
    const firstStep = Math.floor(months / monthsPerStep);
    for (let tried = 0; tried < MONTH_STEPS_TRIED; tried += 1) {
        const moved = new Date(start);
        moved.setUTCMonth(start.getUTCMonth() + (firstStep - tried) * monthsPerStep);
        // The 31st moved into a month of 30 days lands in the month after it.
        const keepsItsDay = moved.getUTCDate() === start.getUTCDate();
        if (keepsItsDay && moved.getTime() <= target.getTime()) return moved;
    }
    return start;
}
