export type CadenceUnit = 'minutes' | 'hours' | 'days' | 'weeks' | 'months';

/** What a stored schedule means. `at` is a time of day as `HH:MM`, in the zone the schedule runs in. */
export type Cadence =
    | { kind: 'manual' }
    | { kind: 'event' }
    /** `minute` is set for hours that do not start on the full hour. */
    | { kind: 'every'; unit: CadenceUnit; count: number; at: string | null; minute?: number }
    /** `days` counts from Sunday = 0. */
    | { kind: 'weekdays'; weeks: number; days: number[]; at: string | null }
    | { kind: 'monthDay'; day: number; at: string | null };

const RULE_UNITS: Readonly<Partial<Record<string, CadenceUnit>>> = {
    MINUTELY: 'minutes',
    HOURLY: 'hours',
    DAILY: 'days',
    WEEKLY: 'weeks',
    MONTHLY: 'months',
};

const RULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const RULE_PARTS: ReadonlySet<string> = new Set([
    'FREQ',
    'INTERVAL',
    'BYHOUR',
    'BYMINUTE',
    'BYDAY',
    'BYMONTHDAY',
]);

const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];

function every(count: number, unit: CadenceUnit, at: string | null = null): Cadence {
    return { kind: 'every', unit, count, at };
}

/** Every so many hours, at this minute of the hour. */
function everyHours(count: number, minute: number): Cadence {
    if (minute === 0) {
        return every(count, 'hours');
    }
    return { kind: 'every', unit: 'hours', count, at: null, minute };
}

/** The number a field holds, or `null` when it is anything else or out of range. */
function numberIn(text: string | undefined, min: number, max: number): number | null {
    if (text === undefined || !/^\d{1,4}$/.test(text)) {
        return null;
    }
    const value = Number(text);
    const isInRange = value >= min && value <= max;
    return isInRange ? value : null;
}

function timeOfDay(hour: number, minute: number): string {
    const hours = String(hour).padStart(2, '0');
    const minutes = String(minute).padStart(2, '0');
    return `${hours}:${minutes}`;
}

/** The week starts on Monday here, so a weekend reads "Saturday and Sunday". */
function sortedDays(days: number[]): number[] {
    const unique = [...new Set(days)];
    return unique.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

/** `1`, `1,3` or `1-5`, where both 0 and 7 are Sunday. */
function cronDays(field: string): number[] | null {
    if (field === '1-5') {
        return MONDAY_TO_FRIDAY;
    }
    const days: number[] = [];
    for (const part of field.split(',')) {
        const day = numberIn(part, 0, 7);
        if (day === null) {
            return null;
        }
        days.push(day % 7);
    }
    return sortedDays(days);
}

/** The step of `*` (1) or `*\/5` (5). */
function cronStep(field: string, max: number): number | null {
    if (field === '*') {
        return 1;
    }
    if (!field.startsWith('*/')) {
        return null;
    }
    return numberIn(field.slice(2), 1, max);
}

/** A schedule that repeats within the day: every so many minutes or hours. */
function parseCronStep(minuteField: string, hourField: string): Cadence | null {
    const minute = numberIn(minuteField, 0, 59);
    if (minute !== null) {
        const hours = cronStep(hourField, 23);
        return hours === null ? null : everyHours(hours, minute);
    }
    const minutes = cronStep(minuteField, 59);
    const isEveryHour = hourField === '*';
    return minutes !== null && isEveryHour ? every(minutes, 'minutes') : null;
}

function parseCronDay(dayField: string, weekdayField: string, at: string): Cadence | null {
    if (dayField === '*') {
        const days = cronDays(weekdayField);
        return days && { kind: 'weekdays', weeks: 1, days, at };
    }
    const day = numberIn(dayField, 1, 31);
    const isAnyWeekday = weekdayField === '*';
    return day !== null && isAnyWeekday ? { kind: 'monthDay', day, at } : null;
}

function cronTime(minuteField: string, hourField: string): string | null {
    const minute = numberIn(minuteField, 0, 59);
    const hour = numberIn(hourField, 0, 23);
    if (minute === null || hour === null) {
        return null;
    }
    return timeOfDay(hour, minute);
}

function parseCron(fields: string[]): Cadence | null {
    const [minuteField, hourField, dayField, monthField, weekdayField] = fields;
    if (monthField !== '*') {
        return null;
    }
    const isEveryDay = dayField === '*' && weekdayField === '*';
    const at = cronTime(minuteField, hourField);
    if (at === null) {
        return isEveryDay ? parseCronStep(minuteField, hourField) : null;
    }
    return isEveryDay ? every(1, 'days', at) : parseCronDay(dayField, weekdayField, at);
}

function ruleParts(rule: string): Map<string, string> | null {
    const parts = new Map<string, string>();
    for (const part of rule.replace(/^RRULE:/i, '').split(';')) {
        const [name, value] = part.toUpperCase().split('=');
        const isKnown = RULE_PARTS.has(name) && Boolean(value);
        if (!isKnown) {
            return null;
        }
        parts.set(name, value);
    }
    return parts;
}

function ruleDays(field: string): number[] | null {
    const days = field.split(',').map((day) => RULE_DAYS.indexOf(day));
    return days.includes(-1) ? null : sortedDays(days);
}

/** `undefined` for a time this page cannot name, such as two hours a day. */
function ruleTime(parts: Map<string, string>): string | null | undefined {
    const hourField = parts.get('BYHOUR');
    const minuteField = parts.get('BYMINUTE');
    if (hourField === undefined) {
        return minuteField === undefined ? null : undefined;
    }
    const hour = numberIn(hourField, 0, 23);
    const minute = numberIn(minuteField, 0, 59);
    if (hour === null || minute === null) {
        return undefined;
    }
    return timeOfDay(hour, minute);
}

interface RuleBase {
    unit: CadenceUnit;
    count: number;
    at: string | null;
}

function ruleBase(parts: Map<string, string>): RuleBase | null {
    const unit = RULE_UNITS[parts.get('FREQ') ?? ''];
    const count = numberIn(parts.get('INTERVAL') ?? '1', 1, 999);
    const at = ruleTime(parts);
    if (!unit || count === null || at === undefined) {
        return null;
    }
    return { unit, count, at };
}

function weeklyRule(dayField: string, { unit, count, at }: RuleBase): Cadence | null {
    const days = unit === 'weeks' ? ruleDays(dayField) : null;
    return days && { kind: 'weekdays', weeks: count, days, at };
}

function monthlyRule(dayField: string, { unit, count, at }: RuleBase): Cadence | null {
    const isEveryMonth = unit === 'months' && count === 1;
    const day = numberIn(dayField, 1, 31);
    return isEveryMonth && day !== null ? { kind: 'monthDay', day, at } : null;
}

function plainRule({ unit, count, at }: RuleBase): Cadence | null {
    const isWithinTheDay = unit === 'minutes' || unit === 'hours';
    return isWithinTheDay && at !== null ? null : every(count, unit, at);
}

/** `FREQ=HOURLY;BYMINUTE=17`: the only rule that names a minute without an hour. */
function hourlyRule(parts: Map<string, string>): Cadence | null {
    const count = numberIn(parts.get('INTERVAL') ?? '1', 1, 999);
    const minute = numberIn(parts.get('BYMINUTE'), 0, 59);
    const hasOtherParts = ['BYHOUR', 'BYDAY', 'BYMONTHDAY'].some((name) => parts.has(name));
    if (count === null || minute === null || hasOtherParts) {
        return null;
    }
    return everyHours(count, minute);
}

function parseRule(rule: string): Cadence | null {
    const parts = ruleParts(rule);
    if (parts?.get('FREQ') === 'HOURLY' && parts.has('BYMINUTE')) {
        return hourlyRule(parts);
    }
    const base = parts && ruleBase(parts);
    if (!base) {
        return null;
    }
    const weekdays = parts.get('BYDAY');
    const monthDay = parts.get('BYMONTHDAY');
    if (weekdays !== undefined && monthDay !== undefined) {
        return null;
    }
    if (weekdays !== undefined) {
        return weeklyRule(weekdays, base);
    }
    return monthDay === undefined ? plainRule(base) : monthlyRule(monthDay, base);
}

/** The named intervals of a Work, `90m` of a data sync and `every 30 min` of a computer. */
function parseInterval(raw: string): Cadence | null {
    const named: Readonly<Record<string, Cadence>> = {
        manual: { kind: 'manual' },
        hourly: every(1, 'hours'),
        daily: every(1, 'days'),
        weekly: every(1, 'weeks'),
        monthly: every(1, 'months'),
    };
    const lower = raw.toLowerCase();
    if (Object.hasOwn(named, lower)) {
        return named[lower];
    }
    const hours = /^every_(\d{1,2})_hours$/.exec(lower);
    if (hours) {
        return every(Number(hours[1]), 'hours');
    }
    const minutesText = /^(\d{1,6})m$/.exec(lower) ?? /^every (\d{1,6}) min$/.exec(lower);
    const minutes = Number(minutesText?.[1] ?? 0);
    if (minutes === 0) {
        return null;
    }
    const isWholeHours = minutes % 60 === 0;
    return isWholeHours ? every(minutes / 60, 'hours') : every(minutes, 'minutes');
}

/** `daily 08:30` and `weekdays 02:00`, as a schedule on a computer is stored. */
function parseDailyTime(raw: string): Cadence | null {
    const match = /^(daily|weekdays) (\d{2}:\d{2})$/.exec(raw);
    if (!match) {
        return null;
    }
    const [, kind, at] = match;
    if (kind === 'daily') {
        return every(1, 'days', at);
    }
    return { kind: 'weekdays', weeks: 1, days: MONDAY_TO_FRIDAY, at };
}

/** `null` for a schedule this page has no words for: the row then shows the text of the API. */
export function parseCadence(raw: string): Cadence | null {
    const text = raw.trim();
    const cronFields = text.split(/\s+/);
    if (cronFields.length === 5) {
        return parseCron(cronFields);
    }
    if (text.includes('=')) {
        return parseRule(text);
    }
    return parseDailyTime(text) ?? parseInterval(text);
}

export function isMondayToFriday(days: number[]): boolean {
    return days.join() === MONDAY_TO_FRIDAY.join();
}
