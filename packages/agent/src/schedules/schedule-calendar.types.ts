import type { ScheduleSourceType, ScheduleStatus } from './schedule-view.types';

/** The longest window one calendar request may ask for, in days. */
export const SCHEDULE_CALENDAR_MAX_DAYS = 92;
/** Times drawn of one schedule. */
export const SCHEDULE_CALENDAR_MAX_PER_SCHEDULE = 500;
/** Times drawn in one answer. */
export const SCHEDULE_CALENDAR_MAX_TIMES = 2_000;
/** How far from its time a run may start and still be the run of that time. */
export const SCHEDULE_FIRE_WINDOW_MS = 10 * 60_000;

export type ScheduleOccurrenceOutcome =
    /** Still to come, or due within the last ten minutes. */
    | 'upcoming'
    /** The schedule is paused, so nothing runs at this time. */
    | 'paused'
    /** Its run waits or is under way. */
    | 'running'
    | 'ran'
    | 'failed'
    | 'did-not-run'
    /** Nothing says whether it ran. Never read as "did not run". */
    | 'unknown';

/** Why a time went the way it did. A translation key under `dashboard.schedules.calendar.reasons`. */
export type ScheduleOccurrenceReasonKey =
    | 'pausedAtTheTime'
    /** The Task was made, and no Agent was there to run it. */
    | 'noAgent'
    /** Skipped: as many Tasks of the schedule as allowed were still open. */
    | 'tooManyOpen'
    | 'cancelled'
    /** The computer was offline. */
    | 'computerOffline'
    /** The run before it was still going. */
    | 'stillRunning'
    | 'syncSkipped';

/** One time of one schedule. */
export interface ScheduleOccurrence {
    scheduleId: string;
    /** ISO, UTC. */
    expectedAt: string;
    outcome: ScheduleOccurrenceOutcome;
    /** What the outcome rests on: a run, the source's own record, or nothing. */
    evidence: 'run' | 'sourceRecord' | 'none';
    /** The run behind `running`, `ran` and `failed`, where the source makes one. */
    runId: string | null;
    /** Where the outcome is told when there is no run to open: the Task, Mission or Work. */
    link: string | null;
    durationMs: number | null;
    costCents: number | null;
    reasonKey: ScheduleOccurrenceReasonKey | null;
}

/** A schedule that has a time in the window. */
export interface ScheduleCalendarEntry {
    id: string;
    sourceType: ScheduleSourceType;
    name: string;
    link: string;
    cadenceRaw: string | null;
    cadenceHuman: string;
    status: ScheduleStatus;
    agentId: string | null;
    agentName: string | null;
}

/** `GET /api/schedules/calendar`. */
export interface ScheduleCalendar {
    from: string;
    to: string;
    /** Server clock, so countdowns do not trust the browser's. */
    generatedAt: string;
    schedules: ScheduleCalendarEntry[];
    /** By time, then by schedule. */
    occurrences: ScheduleOccurrence[];
    /** Schedules with more times than fit: only their first `shown` are here, or none. */
    truncated: { scheduleId: string; shown: number }[];
    /** Matching schedules that can never run, so they have no time to draw. */
    neverRuns: number;
    /** Matching schedules that run on an event, so they have no time to draw. */
    eventDriven: number;
    /** The next planned time of the matching schedules, also when it lies outside the window. */
    nextRunAt: string | null;
    /** Sources that could not be read: their schedules or their past are missing. */
    degradedSources: ScheduleSourceType[];
}
