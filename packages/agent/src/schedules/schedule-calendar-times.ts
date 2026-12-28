import {
    SCHEDULE_CALENDAR_MAX_PER_SCHEDULE,
    SCHEDULE_CALENDAR_MAX_TIMES,
} from './schedule-calendar.types';
import type { ScheduleFire } from './schedule-fires';
import {
    pastTimes,
    plannedTimes,
    type CalendarWindow,
    type TimedSchedule,
} from './schedule-timing';

/** One time to draw. */
export interface CalendarTime {
    schedule: TimedSchedule;
    at: Date;
    isPlanned: boolean;
    /** Set when the time comes from a record, not from the cadence. */
    fire?: ScheduleFire;
}

export interface CalendarTimes {
    times: CalendarTime[];
    truncated: { scheduleId: string; shown: number }[];
}

/** What the sources without fixed times recorded. */
export interface RecordedTimes {
    bySchedule: Map<string, ScheduleFire[]>;
    /** Schedules whose records end here, because there were too many to read. */
    completeUntil: Map<string, Date>;
}

interface TimesOfSchedule {
    schedule: TimedSchedule;
    times: CalendarTime[];
    hasMore: boolean;
}

/**
 * The times of all schedules, as many as fit in one answer. A schedule that
 * runs every few minutes would fill it alone (each Work syncs every 5 minutes
 * unless somebody changes it), so the rare ones get their place first: the
 * weekly report is never pushed out.
 */
export function collectCalendarTimes(
    schedules: TimedSchedule[],
    window: CalendarWindow,
    recorded: RecordedTimes,
): CalendarTimes {
    const result: CalendarTimes = { times: [], truncated: [] };
    const read = schedules.map((schedule) => firstTimes(schedule, window, recorded));
    read.sort((a, b) => a.times.length - b.times.length);
    for (const { schedule, times, hasMore } of read) {
        const room = SCHEDULE_CALENDAR_MAX_TIMES - result.times.length;
        const shown = times.slice(0, room);
        result.times.push(...shown);
        const isCut = hasMore || shown.length < times.length;
        if (isCut) result.truncated.push({ scheduleId: schedule.view.id, shown: shown.length });
    }
    return result;
}

function firstTimes(
    schedule: TimedSchedule,
    window: CalendarWindow,
    recorded: RecordedTimes,
): TimesOfSchedule {
    const id = schedule.view.id;
    const fires = recorded.bySchedule.get(id) ?? [];
    const completeUntil = recorded.completeUntil.get(id) ?? null;
    const times: CalendarTime[] = [];
    for (const time of timesOf(schedule, window, fires)) {
        const isFull = times.length >= SCHEDULE_CALENDAR_MAX_PER_SCHEDULE;
        const isBeyondRecords = completeUntil !== null && time.at > completeUntil;
        if (isFull || isBeyondRecords) return { schedule, times, hasMore: true };
        times.push(time);
    }
    return { schedule, times, hasMore: false };
}

function* timesOf(
    schedule: TimedSchedule,
    window: CalendarWindow,
    fires: ScheduleFire[],
): Generator<CalendarTime> {
    for (const fire of fires) yield { schedule, at: fire.at, isPlanned: false, fire };
    for (const at of pastTimes(schedule, window)) yield { schedule, at, isPlanned: false };
    for (const at of plannedTimes(schedule, window)) yield { schedule, at, isPlanned: true };
}
