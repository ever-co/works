import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThan, type FindOptionsSelect, type Repository } from 'typeorm';
import { databaseClockOffsetMs } from '../database/database-clock';
import { ActivityLog } from '../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { AgentRun } from '../entities/agent-run.entity';
import { Task } from '../entities/task.entity';
import { GenerateStatusType } from '../entities/types';
import { WorkGenerationHistory } from '../entities/work-generation-history.entity';
import { SCHEDULE_FIRE_WINDOW_MS } from './schedule-calendar.types';
import { oldestKeptRun, type ScheduleFire } from './schedule-fires';
import type { CalendarWindow, TimedSchedule } from './schedule-timing';
import type { ScheduleScope, ScheduleSourceType } from './schedule-view.types';

/** Records read of one source for one calendar. */
const FIRES_PER_SOURCE = 5_000;
const IDS_PER_QUERY = 500;

/** The fires of one source, by schedule id, each list in order. */
export interface SourceFires {
    bySchedule: Map<string, ScheduleFire[]>;
    /** There were more records than are read: nothing is known after this time. */
    completeUntil: Date | null;
}

type RunFacts = Pick<
    AgentRun,
    'id' | 'agentId' | 'taskId' | 'status' | 'createdAt' | 'durationMs' | 'costCents'
>;

const RUN_FIELDS: FindOptionsSelect<AgentRun> = {
    id: true,
    agentId: true,
    taskId: true,
    status: true,
    createdAt: true,
    durationMs: true,
    costCents: true,
};

const SYNC_RESULTS = [
    ActivityActionType.DATA_SYNC_SUCCESS,
    ActivityActionType.DATA_SYNC_SKIPPED,
    ActivityActionType.DATA_SYNC_FAILED,
];

/** Reads what the sources recorded about their own runs. It writes nothing. */
@Injectable()
export class ScheduleFireReader {
    constructor(
        @InjectRepository(AgentRun) private readonly runRepo: Repository<AgentRun>,
        @InjectRepository(Task) private readonly taskRepo: Repository<Task>,
        @InjectRepository(ActivityLog) private readonly activityRepo: Repository<ActivityLog>,
        @InjectRepository(WorkGenerationHistory)
        private readonly historyRepo: Repository<WorkGenerationHistory>,
    ) {}

    async read(
        sourceType: ScheduleSourceType,
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        range: CalendarWindow,
    ): Promise<SourceFires> {
        switch (sourceType) {
            case 'agent_heartbeat':
                return this.heartbeats(schedules, scope, range);
            case 'recurring_task':
                return this.recurringTasks(schedules, scope, range);
            case 'mission_tick':
                return this.missionTicks(schedules, scope, range);
            case 'work_schedule':
                return this.workUpdates(schedules, range);
            case 'data_sync':
                return this.dataSyncs(schedules, scope, range);
            default:
                return lastFires(schedules, range);
        }
    }

    /**
     * Whether the schedule ran at all before `time`. Without that, a time
     * nothing ran at may simply be older than the schedule's cadence.
     */
    async ranBefore(schedule: TimedSchedule, scope: ScheduleScope, time: Date): Promise<boolean> {
        const ownerId = schedule.view.ownerId;
        if (schedule.view.sourceType === 'agent_heartbeat') {
            const offset = await databaseClockOffsetMs(this.runRepo.manager);
            const run = await this.runRepo.findOne({
                select: { id: true },
                where: {
                    agentId: ownerId,
                    userId: scope.userId,
                    triggerKind: 'heartbeat',
                    createdAt: LessThan(shifted(time, offset)),
                },
            });
            return run !== null;
        }
        const offset = await databaseClockOffsetMs(this.taskRepo.manager);
        const task = await this.taskRepo.findOne({
            select: { id: true },
            where: {
                parentRecurringTaskId: ownerId,
                userId: scope.userId,
                createdAt: LessThan(shifted(time, offset)),
            },
        });
        return task !== null;
    }

    private async heartbeats(
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        range: CalendarWindow,
    ): Promise<SourceFires> {
        const offset = await databaseClockOffsetMs(this.runRepo.manager);
        const fires = new FireCollector();
        for (const ids of chunks(ownerIdsOf(schedules))) {
            const rows = await this.runRepo.find({
                select: RUN_FIELDS,
                where: {
                    userId: scope.userId,
                    agentId: In(ids),
                    triggerKind: 'heartbeat',
                    createdAt: storedBetween(range, offset),
                },
                order: { createdAt: 'ASC' },
                take: FIRES_PER_SOURCE,
            });
            const runs = inServerTime(rows, offset);
            fires.noteRead(runs);
            for (const run of runs) {
                const fire = { ...factsOfRun(run), at: run.createdAt };
                fires.add(`agent_heartbeat:${run.agentId}`, fire);
            }
        }
        return fires.result();
    }

    /** A recurring Task makes a Task each time, and the Agent's run belongs to that Task. */
    private async recurringTasks(
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        range: CalendarWindow,
    ): Promise<SourceFires> {
        const offset = await databaseClockOffsetMs(this.taskRepo.manager);
        const fires = new FireCollector();
        for (const ids of chunks(ownerIdsOf(schedules))) {
            const rows = await this.taskRepo.find({
                select: { id: true, parentRecurringTaskId: true, createdAt: true },
                where: {
                    userId: scope.userId,
                    parentRecurringTaskId: In(ids),
                    createdAt: storedBetween(range, offset),
                },
                order: { createdAt: 'ASC' },
                take: FIRES_PER_SOURCE,
            });
            const made = inServerTime(rows, offset);
            fires.noteRead(made);
            const runs = await this.runsByTask(made.map((task) => task.id));
            for (const task of made) {
                const fire = fireOfMadeTask(task, runs.get(task.id) ?? [], range.now);
                fires.add(`recurring_task:${task.parentRecurringTaskId}`, fire);
            }
        }
        return fires.result();
    }

    private async runsByTask(taskIds: string[]): Promise<Map<string, RunFacts[]>> {
        const byTask = new Map<string, RunFacts[]>();
        for (const ids of chunks(taskIds)) {
            const runs = await this.runRepo.find({
                select: RUN_FIELDS,
                where: { taskId: In(ids) },
                order: { createdAt: 'ASC' },
            });
            for (const run of runs) {
                const list = byTask.get(run.taskId) ?? [];
                list.push(run);
                byTask.set(run.taskId, list);
            }
        }
        return byTask;
    }

    /** A Mission makes no run: the entry it writes in Activity says that it ran. */
    private async missionTicks(
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        range: CalendarWindow,
    ): Promise<SourceFires> {
        const missions = new Set(ownerIdsOf(schedules));
        const offset = await databaseClockOffsetMs(this.activityRepo.manager);
        const rows = await this.activityRepo.find({
            select: { id: true, status: true, details: true, createdAt: true },
            where: {
                userId: scope.userId,
                actionType: ActivityActionType.MISSION_TICK,
                createdAt: storedBetween(range, offset),
            },
            order: { createdAt: 'ASC' },
            take: FIRES_PER_SOURCE,
        });
        const entries = inServerTime(rows, offset);
        const fires = new FireCollector();
        fires.noteRead(entries);
        for (const entry of entries) {
            const missionId = entry.details?.missionId;
            if (!missions.has(missionId)) continue;
            fires.add(`mission_tick:${missionId}`, {
                at: entry.createdAt,
                outcome: entry.status === ActivityStatus.FAILED ? 'failed' : 'ran',
                evidence: 'sourceRecord',
                link: `/missions/${missionId}`,
            });
        }
        return fires.result();
    }

    private async workUpdates(
        schedules: TimedSchedule[],
        range: CalendarWindow,
    ): Promise<SourceFires> {
        const scheduleOf = new Map<string, TimedSchedule>();
        for (const schedule of schedules) {
            if (schedule.timing.recordId) scheduleOf.set(schedule.timing.recordId, schedule);
        }
        const offset = await databaseClockOffsetMs(this.historyRepo.manager);
        const fires = new FireCollector();
        for (const ids of chunks([...scheduleOf.keys()])) {
            const rows = await this.historyRepo.find({
                select: {
                    id: true,
                    workId: true,
                    scheduleId: true,
                    status: true,
                    durationInSeconds: true,
                    createdAt: true,
                },
                where: { scheduleId: In(ids), createdAt: storedBetween(range, offset) },
                order: { createdAt: 'ASC' },
                take: FIRES_PER_SOURCE,
            });
            const updates = inServerTime(rows, offset);
            fires.noteRead(updates);
            for (const update of updates) {
                const schedule = scheduleOf.get(update.scheduleId);
                fires.add(schedule.view.id, fireOfWorkUpdate(update));
            }
        }
        return fires.result();
    }

    private async dataSyncs(
        schedules: TimedSchedule[],
        scope: ScheduleScope,
        range: CalendarWindow,
    ): Promise<SourceFires> {
        const offset = await databaseClockOffsetMs(this.activityRepo.manager);
        const fires = new FireCollector();
        for (const ids of chunks(ownerIdsOf(schedules))) {
            const rows = await this.activityRepo.find({
                select: {
                    id: true,
                    workId: true,
                    actionType: true,
                    details: true,
                    createdAt: true,
                },
                where: {
                    userId: scope.userId,
                    workId: In(ids),
                    actionType: In(SYNC_RESULTS),
                    createdAt: storedBetween(range, offset),
                },
                order: { createdAt: 'ASC' },
                take: FIRES_PER_SOURCE,
            });
            const entries = inServerTime(rows, offset);
            fires.noteRead(entries);
            // A sync somebody asked for, or a push started, is no time of the schedule.
            const polled = entries.filter((entry) => entry.details?.source === 'poll');
            for (const entry of polled) {
                fires.add(`data_sync:${entry.workId}`, fireOfDataSync(entry));
            }
        }
        return fires.result();
    }
}

class FireCollector {
    private readonly bySchedule = new Map<string, ScheduleFire[]>();
    private completeUntil: Date | null = null;

    add(scheduleId: string, fire: ScheduleFire): void {
        const list = this.bySchedule.get(scheduleId) ?? [];
        list.push(fire);
        this.bySchedule.set(scheduleId, list);
    }

    /** A full read may have left later records behind. */
    noteRead(rows: { createdAt: Date }[]): void {
        if (rows.length < FIRES_PER_SOURCE) return;
        const lastRead = rows[rows.length - 1].createdAt;
        const isEarlier = !this.completeUntil || lastRead < this.completeUntil;
        if (isEarlier) this.completeUntil = lastRead;
    }

    result(): SourceFires {
        return { bySchedule: this.bySchedule, completeUntil: this.completeUntil };
    }
}

function lastFires(schedules: TimedSchedule[], range: CalendarWindow): SourceFires {
    const fires = new FireCollector();
    for (const { view, timing } of schedules) {
        const fire = timing.lastFire;
        const isInRange = fire && fire.at >= range.from && fire.at <= range.to;
        if (isInRange) fires.add(view.id, fire);
    }
    return fires.result();
}

function factsOfRun(run: RunFacts): Omit<ScheduleFire, 'at'> {
    const facts = {
        evidence: 'run' as const,
        runId: run.id,
        durationMs: run.durationMs ?? null,
        costCents: run.costCents ?? null,
    };
    switch (run.status) {
        case 'completed':
            return { ...facts, outcome: 'ran' };
        case 'failed':
            return { ...facts, outcome: 'failed' };
        case 'cancelled':
            return { ...facts, outcome: 'failed', reasonKey: 'cancelled' };
        default:
            return { ...facts, outcome: 'running' };
    }
}

/** One good run is enough: a Task that was tried twice did not fail. */
function fireOfMadeTask(
    task: Pick<Task, 'id' | 'createdAt'>,
    runs: RunFacts[],
    now: Date,
): ScheduleFire {
    const link = `/tasks/${task.id}`;
    const decisive = runs.find((run) => run.status === 'completed') ?? runs[runs.length - 1];
    if (decisive) return { ...factsOfRun(decisive), at: task.createdAt, link };
    const base = { at: task.createdAt, evidence: 'sourceRecord' as const, link };
    const isNew = now.getTime() - task.createdAt.getTime() <= SCHEDULE_FIRE_WINDOW_MS;
    if (isNew) return { ...base, outcome: 'running' };
    const keptFrom = oldestKeptRun(now);
    const runMayBeDeleted = keptFrom !== null && task.createdAt < keptFrom;
    if (runMayBeDeleted) return { ...base, outcome: 'unknown' };
    return { ...base, outcome: 'did-not-run', reasonKey: 'noAgent' };
}

function fireOfWorkUpdate(
    update: Pick<WorkGenerationHistory, 'workId' | 'status' | 'durationInSeconds' | 'createdAt'>,
): ScheduleFire {
    const seconds = update.durationInSeconds ?? null;
    const base = {
        at: update.createdAt,
        evidence: 'sourceRecord' as const,
        link: `/works/${update.workId}/generator/history`,
        durationMs: seconds === null ? null : seconds * 1_000,
    };
    switch (update.status) {
        case GenerateStatusType.GENERATED:
            return { ...base, outcome: 'ran' };
        case GenerateStatusType.CANCELLED:
            return { ...base, outcome: 'failed', reasonKey: 'cancelled' };
        case GenerateStatusType.ERROR:
            return { ...base, outcome: 'failed' };
        default:
            return { ...base, outcome: 'running' };
    }
}

function fireOfDataSync(
    entry: Pick<ActivityLog, 'workId' | 'actionType' | 'details' | 'createdAt'>,
): ScheduleFire {
    const base = {
        at: entry.createdAt,
        evidence: 'sourceRecord' as const,
        link: `/works/${entry.workId}`,
    };
    if (entry.actionType === ActivityActionType.DATA_SYNC_FAILED) {
        return { ...base, outcome: 'failed' };
    }
    // It looked and found nothing new: that is what a sync is for.
    const foundNothingNew = entry.details?.reason === 'no-changes';
    const wasSkipped = entry.actionType === ActivityActionType.DATA_SYNC_SKIPPED;
    if (wasSkipped && !foundNothingNew) {
        return { ...base, outcome: 'did-not-run', reasonKey: 'syncSkipped' };
    }
    return { ...base, outcome: 'ran' };
}

function ownerIdsOf(schedules: TimedSchedule[]): string[] {
    return schedules.map((schedule) => schedule.view.ownerId);
}

function chunks(ids: string[]): string[][] {
    const out: string[][] = [];
    for (let index = 0; index < ids.length; index += IDS_PER_QUERY) {
        out.push(ids.slice(index, index + IDS_PER_QUERY));
    }
    return out;
}

function shifted(time: Date, byMs: number): Date {
    return new Date(time.getTime() + byMs);
}

/** The database writes `createdAt` in its own time zone (see `database-clock.ts`). */
function storedBetween(range: CalendarWindow, offsetMs: number) {
    return Between(shifted(range.from, offsetMs), shifted(range.to, offsetMs));
}

function inServerTime<T extends { createdAt: Date }>(rows: T[], offsetMs: number): T[] {
    if (offsetMs === 0) return rows;
    return rows.map((row) => ({ ...row, createdAt: shifted(row.createdAt, -offsetMs) }));
}
