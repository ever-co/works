import { nextFleetScheduleFire } from '@ever-works/contracts';
import { computeNextHeartbeat } from '../agents/heartbeat-cron';
import { computeNextUpstreamSync } from '../app-works/upstream-schedule';
import { WorkScheduleCadence } from '../entities/types';
import { nextWorkCadenceRun } from '../services/work-schedule-cadence';
import { computeOccurrenceAround } from '../tasks-domain/recurrence-around';
import type { ScheduleFire } from './schedule-fires';
import type { ScheduleHealthInput } from './schedule-health.service';
import type { ScheduleView } from './schedule-view.types';

/** What the calendar needs to know of a schedule besides its row and its cadence. */
export interface ScheduleTiming {
    /**
     * The stored time of the next run, also while the schedule is paused. Null
     * when none is planned, and for a Mission, which stores none.
     */
    nextAt?: Date | null;
    /** The zone of the cadence's times. UTC when absent. */
    timeZone?: string | null;
    /** The schedule did not exist before. */
    createdAt?: Date | null;
    /** The one run a source remembers when it keeps no list of them. */
    lastFire?: ScheduleFire | null;
    /** When the latest time of a recurring Task was skipped because too many were open. */
    skippedAt?: Date | null;
    /** The id its runs are recorded under, when it is not the owner's. */
    recordId?: string | null;
}

export interface TimedSchedule {
    view: ScheduleView;
    facts: Omit<ScheduleHealthInput, 'now'>;
    timing: ScheduleTiming;
}

export interface CalendarWindow {
    from: Date;
    to: Date;
    now: Date;
}

/** The first time a cadence names strictly after `after`. */
type CadenceStep = (after: Date) => Date | null;

const DAY_MS = 86_400_000;

/** Days after which the times of a Work's cadence repeat. A month has no such number. */
const WORK_CADENCE_DAYS: Partial<Record<string, number>> = {
    [WorkScheduleCadence.HOURLY]: 1,
    [WorkScheduleCadence.EVERY_3_HOURS]: 1,
    [WorkScheduleCadence.EVERY_8_HOURS]: 1,
    [WorkScheduleCadence.EVERY_12_HOURS]: 1,
    [WorkScheduleCadence.DAILY]: 1,
    [WorkScheduleCadence.WEEKLY]: 7,
};

/** Sources whose cadence is a length of time. Their past times follow from nothing but their records. */
const COUNTED_FROM_THE_LAST_RUN = new Set(['work_schedule', 'source_validation', 'data_sync']);

export function countsFromLastRun(schedule: TimedSchedule): boolean {
    return COUNTED_FROM_THE_LAST_RUN.has(schedule.view.sourceType);
}

function cadenceStepOf(schedule: TimedSchedule): CadenceStep | null {
    const { view, facts, timing } = schedule;
    const cadence = facts.cadence;
    switch (view.sourceType) {
        case 'recurring_task': {
            const isCron = facts.cadenceKind === 'cron';
            return (after) =>
                computeOccurrenceAround({
                    cron: isCron ? cadence : null,
                    rule: isCron ? null : cadence,
                    after,
                    knownRun: timing.nextAt ?? null,
                    timezone: timing.timeZone ?? null,
                    recurrenceEndsAt: facts.endsAt ?? null,
                });
        }
        case 'agent_heartbeat':
        case 'mission_tick':
            return (after) => computeNextHeartbeat(cadence, after);
        case 'app_upstream_sync':
            return (after) => computeNextUpstreamSync(cadence, after, view.ownerId);
        case 'work_schedule':
        case 'source_validation':
            return workCadenceStep(cadence);
        case 'data_sync':
            return intervalStep(cadence);
        case 'node_schedule':
            return commandStep(view);
        default:
            return null;
    }
}

function workCadenceStep(cadence: string | null | undefined): CadenceStep | null {
    if (!cadence) return null;
    return (after) => {
        const next = nextWorkCadenceRun(cadence, after);
        // A cadence it does not know gives the same time back.
        const movesOn = next.getTime() > after.getTime();
        return movesOn ? next : null;
    };
}

function intervalMs(cadence: string | null | undefined): number | null {
    const minutes = Number.parseInt(cadence ?? '', 10);
    if (!Number.isFinite(minutes) || minutes <= 0) return null;
    return minutes * 60_000;
}

function intervalStep(cadence: string | null | undefined): CadenceStep | null {
    const interval = intervalMs(cadence);
    if (interval === null) return null;
    return (after) => new Date(after.getTime() + interval);
}

function commandStep(view: ScheduleView): CadenceStep | null {
    const cadence = view.nodeSchedule?.cadence;
    if (!cadence) return null;
    return (after) => {
        const next = nextFleetScheduleFire(cadence, view.nodeTimeZone, after.getTime());
        return next === null ? null : new Date(next);
    };
}

function later(a: Date, b: Date | null | undefined): Date {
    if (!b) return a;
    return b.getTime() > a.getTime() ? b : a;
}

function justBefore(time: Date): Date {
    return new Date(time.getTime() - 1);
}

/** The times up to now a cadence named, whether or not something ran at them. */
export function* pastTimes(schedule: TimedSchedule, window: CalendarWindow): Generator<Date> {
    if (countsFromLastRun(schedule)) return;
    const step = cadenceStepOf(schedule);
    if (!step) return;
    const end = Math.min(window.now.getTime(), window.to.getTime() - 1);
    let time = step(justBefore(later(window.from, schedule.timing.createdAt)));
    while (time && time.getTime() <= end) {
        yield time;
        time = step(time);
    }
}

/** The times still to come. A paused schedule keeps them: they are drawn as paused. */
export function* plannedTimes(schedule: TimedSchedule, window: CalendarWindow): Generator<Date> {
    const { view, facts } = schedule;
    const keepsTimes = view.enabled || view.status === 'paused';
    const neverRuns = view.health?.ok === false;
    if (!keepsTimes || neverRuns) return;
    const step = cadenceStepOf(schedule);
    if (!step) return;

    let left = runsLeft(facts);
    let time = firstPlannedTime(schedule, step, window.now);
    while (time && left > 0 && time.getTime() < window.to.getTime()) {
        const inWindow = time.getTime() >= window.from.getTime();
        if (inWindow) yield time;
        left -= 1;
        const canSkipAhead = !inWindow && left === Infinity;
        time = step(canSkipAhead ? skipTowards(schedule, time, window.from) : time);
    }
}

/** Where to go on from, before `from`: a far week needs no step for every time in between. */
function skipTowards(schedule: TimedSchedule, time: Date, from: Date): Date {
    if (!countsFromLastRun(schedule)) return justBefore(from);
    const { view, facts } = schedule;
    const gap = from.getTime() - time.getTime();
    if (view.sourceType === 'data_sync') {
        const interval = intervalMs(facts.cadence);
        const intervals = Math.ceil(gap / interval) - 1;
        return new Date(time.getTime() + intervals * interval);
    }
    const days = WORK_CADENCE_DAYS[facts.cadence];
    if (!days) return time;
    // One round short: the day a clock is set back is longer than the others.
    const rounds = Math.max(0, Math.ceil(gap / (days * DAY_MS)) - 2);
    const moved = new Date(time);
    moved.setDate(moved.getDate() + rounds * days);
    return moved;
}

/** How often a recurring Task may still run. */
function runsLeft(facts: TimedSchedule['facts']): number {
    if (facts.maxOccurrences == null) return Infinity;
    return facts.maxOccurrences - (facts.occurredCount ?? 0);
}

function firstPlannedTime(schedule: TimedSchedule, step: CadenceStep, now: Date): Date | null {
    const stored = schedule.timing.nextAt ?? null;
    const isToCome = stored !== null && stored.getTime() > now.getTime();
    if (isToCome) return stored;
    const followsCadence = !countsFromLastRun(schedule);
    if (followsCadence) return step(now);
    // Overdue: it runs as soon as it is its turn.
    return stored ? now : null;
}
