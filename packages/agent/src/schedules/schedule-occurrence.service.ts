import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
    collectCalendarTimes,
    type CalendarTime,
    type RecordedTimes,
} from './schedule-calendar-times';
import {
    SCHEDULE_CALENDAR_MAX_DAYS,
    SCHEDULE_FIRE_WINDOW_MS,
    type ScheduleCalendar,
    type ScheduleCalendarEntry,
    type ScheduleOccurrence,
} from './schedule-calendar.types';
import { ScheduleFireReader, type SourceFires } from './schedule-fire.reader';
import {
    matchFires,
    occurrenceOfFire,
    occurrenceWithoutFire,
    oldestKeptRun,
    type ScheduleFire,
} from './schedule-fires';
import { countsFromLastRun, type CalendarWindow, type TimedSchedule } from './schedule-timing';
import type {
    SchedulePageFilters,
    ScheduleScope,
    ScheduleSourceType,
    ScheduleView,
} from './schedule-view.types';
import { SchedulesService } from './schedules.service';

const DAY_MS = 86_400_000;

/** Sources that make a run, or a Task with a run, every time. Only for them a missing run says something. */
const RECORDS_EVERY_FIRE = new Set<ScheduleSourceType>(['agent_heartbeat', 'recurring_task']);

/** The past times of one schedule, and what was read about them. */
interface PastOfSchedule {
    schedule: TimedSchedule;
    times: Date[];
    fires: ScheduleFire[];
    /** Nothing is known of times before this one, their runs are deleted. */
    knownFrom: Date | null;
    /** Nothing is known of times after this one. */
    knownUntil: Date | null;
    /** The source could not be read at all. */
    isUnreadable: boolean;
}

/**
 * The calendar of the Schedules page (AW-10 §4.8): every time the schedules
 * run at inside a window, and for the past ones whether they did.
 *
 * A time is only called "did not run" when the source would have left a
 * record. Everything else without one is "unknown".
 */
@Injectable()
export class ScheduleOccurrenceService {
    private readonly logger = new Logger(ScheduleOccurrenceService.name);

    constructor(
        private readonly schedules: SchedulesService,
        private readonly fires: ScheduleFireReader,
    ) {}

    async getCalendar(
        scope: ScheduleScope,
        range: { from: Date; to: Date },
        filters: SchedulePageFilters = {},
        now: Date = new Date(),
    ): Promise<ScheduleCalendar> {
        assertRange(range);
        const window: CalendarWindow = { ...range, now };
        const read = await this.schedules.getTimedSchedules(scope, filters, now);
        const degraded = new Set(read.degraded);

        const recorded = await this.readRecordedTimes(read.schedules, scope, window, degraded);
        const drawn = collectCalendarTimes(read.schedules, window, recorded);
        const past = await this.readPast(drawn.times, scope, now, degraded);
        const occurrences = [
            ...plannedOccurrences(drawn.times),
            ...recordedOccurrences(drawn.times),
            ...(await this.judgePast(past, scope, now)),
        ];
        const nameOf = new Map(read.schedules.map(({ view }) => [view.id, view.ownerName]));
        occurrences.sort((a, b) => {
            const byTime = a.expectedAt.localeCompare(b.expectedAt);
            if (byTime !== 0) return byTime;
            return nameOf.get(a.scheduleId).localeCompare(nameOf.get(b.scheduleId));
        });

        const views = read.schedules.map((schedule) => schedule.view);
        const drawnIds = new Set(
            [...occurrences, ...drawn.truncated].map((entry) => entry.scheduleId),
        );
        return {
            from: range.from.toISOString(),
            to: range.to.toISOString(),
            generatedAt: now.toISOString(),
            schedules: views.filter((view) => drawnIds.has(view.id)).map(entryOf),
            occurrences,
            truncated: drawn.truncated,
            neverRuns: views.filter((view) => view.health?.ok === false).length,
            eventDriven: views.filter((view) => view.sourceType === 'inbound_trigger').length,
            nextRunAt: earliestNextRun(views),
            degradedSources: [...degraded],
        };
    }

    /** The sources whose past times are their records: a cadence of "every day" names no hour. */
    private async readRecordedTimes(
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        window: CalendarWindow,
        degraded: Set<ScheduleSourceType>,
    ): Promise<RecordedTimes> {
        const recorded: RecordedTimes = { bySchedule: new Map(), completeUntil: new Map() };
        const hasPast = window.from.getTime() <= window.now.getTime();
        if (!hasPast) return recorded;
        const range = { ...window, to: earlierOf(window.to, window.now) };
        const counted = groupBySource(schedules.filter(countsFromLastRun));
        for (const [sourceType, group] of counted) {
            const fires = await this.readFires(sourceType, group, scope, range, degraded);
            for (const [id, list] of fires?.bySchedule ?? []) {
                recorded.bySchedule.set(id, list);
                if (fires.completeUntil) recorded.completeUntil.set(id, fires.completeUntil);
            }
        }
        return recorded;
    }

    private async readPast(
        times: CalendarTime[],
        scope: ScheduleScope,
        now: Date,
        degraded: Set<ScheduleSourceType>,
    ): Promise<PastOfSchedule[]> {
        const bySchedule = new Map<TimedSchedule, Date[]>();
        for (const time of times) {
            if (time.isPlanned || time.fire) continue;
            const list = bySchedule.get(time.schedule) ?? [];
            list.push(time.at);
            bySchedule.set(time.schedule, list);
        }
        const out: PastOfSchedule[] = [];
        for (const [sourceType, group] of groupBySource([...bySchedule.keys()])) {
            const reach = reachOf(group.flatMap((schedule) => bySchedule.get(schedule)));
            const range = { ...reach, now };
            const read = await this.readFires(sourceType, group, scope, range, degraded);
            for (const schedule of group) {
                out.push({
                    schedule,
                    times: bySchedule.get(schedule),
                    fires: read?.bySchedule.get(schedule.view.id) ?? [],
                    knownFrom: oldestKeptRun(now),
                    knownUntil: read?.completeUntil ?? null,
                    isUnreadable: read === null,
                });
            }
        }
        return out;
    }

    /** A source that cannot be read leaves its past unknown; the rest of the calendar stands. */
    private async readFires(
        sourceType: ScheduleSourceType,
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        range: CalendarWindow,
        degraded: Set<ScheduleSourceType>,
    ): Promise<SourceFires | null> {
        try {
            return await this.fires.read(sourceType, schedules, scope, range);
        } catch (error) {
            degraded.add(sourceType);
            this.logger.warn(`The runs of ${sourceType} could not be read: ${String(error)}`);
            return null;
        }
    }

    private async judgePast(
        past: PastOfSchedule[],
        scope: ScheduleScope,
        now: Date,
    ): Promise<ScheduleOccurrence[]> {
        const out: ScheduleOccurrence[] = [];
        for (const entry of past) {
            const matched = matchFires(entry.times, entry.fires);
            const ranSince = await this.ranSince(entry, matched, scope);
            const id = entry.schedule.view.id;
            entry.times.forEach((time, index) => {
                const fire = matched.get(index);
                const judged = fire
                    ? occurrenceOfFire(id, time, fire)
                    : judgeMissing(entry, time, ranSince, now);
                if (judged) out.push(judged);
            });
        }
        return out;
    }

    /** From when on the schedule is known to have run: null when it is not known at all. */
    private async ranSince(
        entry: PastOfSchedule,
        matched: Map<number, ScheduleFire>,
        scope: ScheduleScope,
    ): Promise<Date | null> {
        const { schedule, times, fires } = entry;
        const canTell = RECORDS_EVERY_FIRE.has(schedule.view.sourceType) && !entry.isUnreadable;
        if (!canTell) return null;
        const firstRecord = fires[0]?.at ?? null;
        const firstMissing = times.find((_, index) => !matched.has(index));
        const nothingMissing = firstMissing === undefined;
        const ranBeforeIt = firstRecord !== null && firstRecord <= firstMissing;
        if (nothingMissing || ranBeforeIt) return firstRecord;
        try {
            const ranEarlier = await this.fires.ranBefore(schedule, scope, firstMissing);
            return ranEarlier ? firstMissing : firstRecord;
        } catch (error) {
            this.logger.warn(`Earlier runs of ${schedule.view.id} not read: ${String(error)}`);
            return firstRecord;
        }
    }
}

/** What a time without a record is, or null when it was never due. */
function judgeMissing(
    entry: PastOfSchedule,
    time: Date,
    ranSince: Date | null,
    now: Date,
): ScheduleOccurrence | null {
    const { view, timing } = entry.schedule;
    // The end of an ended schedule is not stored, so nothing was due that nothing ran at.
    if (view.status === 'ended') return null;
    if (view.status === 'paused') {
        const pausedAt = view.pausedAt ? new Date(view.pausedAt) : null;
        const wasPaused = pausedAt !== null && time >= pausedAt;
        if (wasPaused) return occurrenceWithoutFire(view.id, time, 'paused', 'pausedAtTheTime');
        if (!pausedAt) return occurrenceWithoutFire(view.id, time, 'unknown');
    }
    const isDue = view.enabled && now.getTime() - time.getTime() <= SCHEDULE_FIRE_WINDOW_MS;
    if (isDue) return occurrenceWithoutFire(view.id, time, 'upcoming');
    if (wasSkippedAt(timing.skippedAt, time)) {
        return occurrenceWithoutFire(view.id, time, 'did-not-run', 'tooManyOpen');
    }
    const isStopped = !view.enabled && view.status !== 'paused';
    const isTooOld = entry.knownFrom !== null && time < entry.knownFrom;
    const isUnread = entry.knownUntil !== null && time > entry.knownUntil;
    const wasRunning = ranSince !== null && time >= ranSince;
    if (isStopped || isTooOld || isUnread || !wasRunning) {
        return occurrenceWithoutFire(view.id, time, 'unknown');
    }
    return occurrenceWithoutFire(view.id, time, 'did-not-run');
}

function wasSkippedAt(skippedAt: Date | null | undefined, time: Date): boolean {
    if (!skippedAt) return false;
    const wait = skippedAt.getTime() - time.getTime();
    return wait >= 0 && wait <= SCHEDULE_FIRE_WINDOW_MS;
}

function plannedOccurrences(times: CalendarTime[]): ScheduleOccurrence[] {
    return times
        .filter((time) => time.isPlanned)
        .map(({ schedule, at }) => {
            const outcome = schedule.view.status === 'paused' ? 'paused' : 'upcoming';
            return occurrenceWithoutFire(schedule.view.id, at, outcome);
        });
}

function recordedOccurrences(times: CalendarTime[]): ScheduleOccurrence[] {
    return times
        .filter((time) => time.fire)
        .map(({ schedule, at, fire }) => occurrenceOfFire(schedule.view.id, at, fire));
}

function assertRange(range: { from: Date; to: Date }): void {
    const length = range.to.getTime() - range.from.getTime();
    // Not a number for a date that names no day, such as a week of the year.
    if (!(length > 0)) {
        throw new BadRequestException({
            code: 'CALENDAR_RANGE_INVALID',
            message: 'The end of the calendar must be after its start.',
        });
    }
    // Whole days: the day a clock is set back is an hour longer.
    if (Math.floor(length / DAY_MS) > SCHEDULE_CALENDAR_MAX_DAYS) {
        throw new BadRequestException({
            code: 'CALENDAR_RANGE_TOO_WIDE',
            message: `Calendar shows up to ${SCHEDULE_CALENDAR_MAX_DAYS} days at a time.`,
        });
    }
}

function reachOf(times: Date[]): { from: Date; to: Date } {
    const stamps = times.map((time) => time.getTime());
    return {
        from: new Date(stamps.reduce((a, b) => Math.min(a, b)) - SCHEDULE_FIRE_WINDOW_MS),
        to: new Date(stamps.reduce((a, b) => Math.max(a, b)) + SCHEDULE_FIRE_WINDOW_MS),
    };
}

function groupBySource(schedules: TimedSchedule[]): Map<ScheduleSourceType, TimedSchedule[]> {
    const groups = new Map<ScheduleSourceType, TimedSchedule[]>();
    for (const schedule of schedules) {
        const group = groups.get(schedule.view.sourceType) ?? [];
        group.push(schedule);
        groups.set(schedule.view.sourceType, group);
    }
    return groups;
}

function earlierOf(a: Date, b: Date): Date {
    return a.getTime() < b.getTime() ? a : b;
}

function earliestNextRun(views: ScheduleView[]): string | null {
    const times = views.map((view) => view.nextRunAt).filter((time) => time !== null);
    return times.reduce((first, time) => (first === null || time < first ? time : first), null);
}

function entryOf(view: ScheduleView): ScheduleCalendarEntry {
    return {
        id: view.id,
        sourceType: view.sourceType,
        name: view.ownerName,
        link: view.ownerLink,
        cadenceRaw: view.cadenceRaw,
        cadenceHuman: view.cadenceHuman,
        status: view.status,
        agentId: view.agentId ?? null,
        agentName: view.agentName ?? null,
    };
}
