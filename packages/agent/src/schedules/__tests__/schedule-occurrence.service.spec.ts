import { DataSource, type Repository } from 'typeorm';
import { ENTITIES } from '../../database/database.config';
import { ActivityLog } from '../../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../../entities/activity-log.types';
import { AgentRun } from '../../entities/agent-run.entity';
import { Agent, AgentStatus } from '../../entities/agent.entity';
import { InboundTrigger } from '../../entities/inbound-trigger.entity';
import { Mission, MissionStatus, MissionType } from '../../entities/mission.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { Task } from '../../entities/task.entity';
import { WorkGenerationHistory } from '../../entities/work-generation-history.entity';
import { WorkSchedule } from '../../entities/work-schedule.entity';
import { Work } from '../../entities/work.entity';
import { ScheduleFireReader } from '../schedule-fire.reader';
import { ScheduleOccurrenceService } from '../schedule-occurrence.service';
import { SchedulesService } from '../schedules.service';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SCOPE = { userId: USER, organizationId: null };

/** A Wednesday. */
const NOW = new Date('2026-09-16T12:00:00.000Z');
const WEEK = {
    from: new Date('2026-09-14T00:00:00.000Z'),
    to: new Date('2026-09-21T00:00:00.000Z'),
};

/** The calendar over the real tables: the times come from the rows, the outcomes from the runs. */
describe('ScheduleOccurrenceService', () => {
    let dataSource: DataSource;
    let service: ScheduleOccurrenceService;
    let reader: ScheduleFireReader;

    const repo = <T extends object>(entity: new () => T): Repository<T> =>
        dataSource.getRepository(entity);

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        reader = new ScheduleFireReader(
            repo(AgentRun),
            repo(Task),
            repo(ActivityLog),
            repo(WorkGenerationHistory),
        );
        const schedules = new SchedulesService(
            repo(Task),
            repo(Agent),
            repo(WorkSchedule),
            repo(Mission),
            repo(Work),
            repo(InboundTrigger),
            repo(TaskAssignee),
        );
        service = new ScheduleOccurrenceService(schedules, reader);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        for (const entity of [Task, Agent, AgentRun, ActivityLog, Mission, Work, WorkSchedule]) {
            await repo(entity as new () => object).clear();
        }
        await repo(WorkGenerationHistory).clear();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        delete process.env.AGENT_RUN_RETENTION_DAYS;
    });

    function saveAgent(values: Partial<Agent> = {}) {
        return repo(Agent).save({
            id: AGENT,
            userId: USER,
            scope: 'tenant',
            name: 'Inbox agent',
            slug: `inbox-${values.id ?? 'agent'}`,
            status: AgentStatus.ACTIVE,
            permissions: {},
            heartbeatCadence: '0 9 * * *',
            nextHeartbeatAt: new Date('2026-09-17T09:00:00.000Z'),
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            ...values,
        } as unknown as Agent);
    }

    function saveRun(at: string, values: Partial<AgentRun> = {}) {
        return repo(AgentRun).save({
            agentId: AGENT,
            userId: USER,
            triggerKind: 'heartbeat',
            status: 'completed',
            createdAt: new Date(at),
            ...values,
        } as AgentRun);
    }

    function saveTask(values: Partial<Task>) {
        return repo(Task).save({
            userId: USER,
            title: 'Weekly report',
            slug: `T-${Math.random()}`,
            createdByType: 'user',
            createdById: USER,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            ...values,
        } as Task);
    }

    async function read(range = WEEK, filters = {}) {
        const calendar = await service.getCalendar(SCOPE, range, filters, NOW);
        const outcomes = calendar.occurrences.map(
            (one) => `${one.expectedAt.slice(5, 16)} ${one.outcome}`,
        );
        return { calendar, outcomes };
    }

    it('says of a daily heartbeat what ran, failed, was missed and is still to come', async () => {
        await saveAgent();
        const run = await saveRun('2026-09-14T09:03:00.000Z', {
            durationMs: 242_000,
            costCents: 11,
        });
        await saveRun('2026-09-16T09:00:04.000Z', { status: 'failed' });

        const { calendar, outcomes } = await read();
        expect(outcomes).toEqual([
            '09-14T09:00 ran',
            '09-15T09:00 did-not-run',
            '09-16T09:00 failed',
            '09-17T09:00 upcoming',
            '09-18T09:00 upcoming',
            '09-19T09:00 upcoming',
            '09-20T09:00 upcoming',
        ]);
        expect(calendar.occurrences[0]).toEqual({
            scheduleId: `agent_heartbeat:${AGENT}`,
            expectedAt: '2026-09-14T09:00:00.000Z',
            outcome: 'ran',
            evidence: 'run',
            runId: run.id,
            link: null,
            durationMs: 242_000,
            costCents: 11,
            reasonKey: null,
        });
        expect(calendar.schedules).toHaveLength(1);
        expect(calendar.schedules[0]).toMatchObject({ name: 'Inbox agent', status: 'active' });
        expect(calendar.generatedAt).toBe(NOW.toISOString());
        expect(calendar.nextRunAt).toBe('2026-09-17T09:00:00.000Z');
    });

    it('does not take a run eleven minutes away, or one a person started, for the planned one', async () => {
        await saveAgent();
        await saveRun('2026-09-13T09:00:00.000Z');
        await saveRun('2026-09-14T09:11:00.000Z');
        await saveRun('2026-09-15T09:01:00.000Z', { triggerKind: 'manual' });
        const { outcomes } = await read();
        expect(outcomes.slice(0, 2)).toEqual([
            '09-14T09:00 did-not-run',
            '09-15T09:00 did-not-run',
        ]);
    });

    it('leaves a time unknown when the schedule is not known to have run before', async () => {
        await saveAgent();
        await saveRun('2026-09-15T09:00:00.000Z');
        const { outcomes } = await read();
        expect(outcomes.slice(0, 3)).toEqual([
            '09-14T09:00 unknown',
            '09-15T09:00 ran',
            '09-16T09:00 did-not-run',
        ]);
    });

    it('leaves times unknown whose runs are deleted by now', async () => {
        process.env.AGENT_RUN_RETENTION_DAYS = '30';
        await saveAgent();
        await saveRun('2026-07-01T09:00:00.000Z');
        const { outcomes } = await read({
            from: new Date('2026-08-16T00:00:00.000Z'),
            to: new Date('2026-08-19T00:00:00.000Z'),
        });
        expect(outcomes).toEqual([
            '08-16T09:00 unknown',
            '08-17T09:00 unknown',
            '08-18T09:00 did-not-run',
        ]);
    });

    it('keeps the past known and the rest standing when the runs cannot be read', async () => {
        await saveAgent();
        jest.spyOn(reader, 'read').mockRejectedValue(new Error('no such table'));
        const { calendar, outcomes } = await read();
        expect(outcomes.slice(2, 4)).toEqual(['09-16T09:00 unknown', '09-17T09:00 upcoming']);
        expect(calendar.degradedSources).toEqual(['agent_heartbeat']);
    });

    it('draws a paused schedule as paused from the pause on', async () => {
        await saveAgent({ heartbeatPausedAt: new Date('2026-09-15T18:00:00.000Z') });
        await saveRun('2026-09-14T09:00:00.000Z');
        const { calendar, outcomes } = await read();
        expect(outcomes).toEqual([
            '09-14T09:00 ran',
            '09-15T09:00 did-not-run',
            '09-16T09:00 paused',
            '09-17T09:00 paused',
            '09-18T09:00 paused',
            '09-19T09:00 paused',
            '09-20T09:00 paused',
        ]);
        expect(calendar.occurrences[2].reasonKey).toBe('pausedAtTheTime');
    });

    it('waits ten minutes before it calls a time missed', async () => {
        await saveAgent({ heartbeatCadence: '55 11 * * *' });
        await saveRun('2026-09-15T11:55:00.000Z');
        const { outcomes } = await read();
        expect(outcomes.slice(1, 3)).toEqual(['09-15T11:55 ran', '09-16T11:55 upcoming']);
    });

    it('keeps the hour of a recurring Task when the clocks change', async () => {
        await saveTask({
            isRecurring: true,
            agentId: AGENT,
            recurrenceRule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0',
            recurrenceTimezone: 'Europe/Berlin',
            nextOccurrenceAt: new Date('2026-09-17T07:00:00.000Z'),
        });
        await saveAgent({ heartbeatCadence: null });
        const { outcomes } = await read({
            from: new Date('2026-10-24T00:00:00.000Z'),
            to: new Date('2026-10-27T00:00:00.000Z'),
        });
        expect(outcomes).toEqual([
            '10-24T07:00 upcoming',
            '10-25T08:00 upcoming',
            '10-26T08:00 upcoming',
        ]);
    });

    it('counts "every 2 weeks" from the stored next run, back and forward', async () => {
        await saveAgent({ heartbeatCadence: null });
        await saveTask({
            isRecurring: true,
            agentId: AGENT,
            recurrenceRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;BYHOUR=10;BYMINUTE=0',
            nextOccurrenceAt: new Date('2026-09-22T10:00:00.000Z'),
        });
        const { outcomes } = await read({
            from: new Date('2026-08-20T00:00:00.000Z'),
            to: new Date('2026-10-21T00:00:00.000Z'),
        });
        expect(outcomes).toEqual([
            '08-25T10:00 unknown',
            '09-08T10:00 unknown',
            '09-22T10:00 upcoming',
            '10-06T10:00 upcoming',
            '10-20T10:00 upcoming',
        ]);
    });

    it('reads a monthly Task from the Tasks it made and their runs', async () => {
        await saveAgent({ heartbeatCadence: null });
        const template = await saveTask({
            isRecurring: true,
            agentId: AGENT,
            recurrenceCron: '0 6 1 * *',
            nextOccurrenceAt: new Date('2026-10-01T06:00:00.000Z'),
            recurrenceMaxOccurrences: 5,
            recurrenceOccurredCount: 4,
        });
        const made = (at: string) =>
            saveTask({ parentRecurringTaskId: template.id, createdAt: new Date(at) });
        const july = await made('2026-07-01T06:00:20.000Z');
        const august = await made('2026-08-01T06:00:20.000Z');
        await saveRun('2026-07-01T06:00:21.000Z', { taskId: july.id, status: 'failed' });
        const good = await saveRun('2026-07-01T06:40:00.000Z', { taskId: july.id });

        const { calendar, outcomes } = await read({
            from: new Date('2026-07-01T00:00:00.000Z'),
            to: new Date('2026-10-01T00:00:00.000Z'),
        });
        expect(outcomes).toEqual([
            '07-01T06:00 ran',
            '08-01T06:00 did-not-run',
            '09-01T06:00 did-not-run',
        ]);
        expect(calendar.occurrences[0].runId).toBe(good.id);
        expect(calendar.occurrences[1]).toMatchObject({
            reasonKey: 'noAgent',
            link: `/tasks/${august.id}`,
        });

        const later = await read({
            from: new Date('2026-09-20T00:00:00.000Z'),
            to: new Date('2026-12-20T00:00:00.000Z'),
        });
        expect(later.outcomes).toEqual(['10-01T06:00 upcoming']);
    });

    it('never says that a Mission did not run: it makes no run', async () => {
        const mission = await repo(Mission).save({
            userId: USER,
            title: 'Weekly idea scan',
            description: 'Ideas',
            type: MissionType.SCHEDULED,
            status: MissionStatus.ACTIVE,
            schedule: '0 6 * * *',
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
        } as Mission);
        await repo(ActivityLog).save({
            userId: USER,
            actionType: ActivityActionType.MISSION_TICK,
            action: 'mission.tick',
            status: ActivityStatus.COMPLETED,
            summary: 'ticked',
            details: { missionId: mission.id },
            createdAt: new Date('2026-09-15T06:00:30.000Z'),
        } as ActivityLog);
        const { calendar, outcomes } = await read();
        expect(outcomes.slice(0, 4)).toEqual([
            '09-14T06:00 unknown',
            '09-15T06:00 ran',
            '09-16T06:00 unknown',
            '09-17T06:00 upcoming',
        ]);
        expect(calendar.occurrences[1]).toMatchObject({
            evidence: 'sourceRecord',
            runId: null,
            link: `/missions/${mission.id}`,
        });
    });

    it('takes the past updates of a Work from its history', async () => {
        const work = await repo(Work).save({
            userId: USER,
            name: 'Garden guide',
            slug: 'garden-guide',
            description: 'Plants',
            syncIntervalMinutes: 0,
        } as Work);
        const schedule = await repo(WorkSchedule).save({
            workId: work.id,
            userId: USER,
            cadence: 'daily',
            status: 'active',
            nextRunAt: new Date('2026-09-17T08:20:00.000Z'),
        } as WorkSchedule);
        await repo(WorkGenerationHistory).save({
            workId: work.id,
            scheduleId: schedule.id,
            triggeredBy: 'schedule',
            status: 'generated',
            durationInSeconds: 90,
            createdAt: new Date('2026-09-15T08:20:12.000Z'),
        } as WorkGenerationHistory);
        const { calendar, outcomes } = await read();
        expect(outcomes).toEqual([
            '09-15T08:20 ran',
            '09-17T08:20 upcoming',
            '09-18T08:20 upcoming',
            '09-19T08:20 upcoming',
            '09-20T08:20 upcoming',
        ]);
        expect(calendar.occurrences[0]).toMatchObject({
            link: `/works/${work.id}/generator/history`,
            durationMs: 90_000,
        });
    });

    it.each([
        { cadence: 'every_3_hours', next: '2026-09-16T15:00:00.000Z', times: 8, first: '00:00' },
        { cadence: 'daily', next: '2026-09-17T08:20:00.000Z', times: 1, first: '08:20' },
    ])('goes to a day centuries ahead at once for $cadence', async (row) => {
        const work = await repo(Work).save({
            userId: USER,
            name: 'Garden guide',
            slug: 'garden-guide',
            description: 'Plants',
            syncIntervalMinutes: 5,
            lastPolledAt: new Date('2026-09-16T11:57:00.000Z'),
        } as Work);
        await repo(WorkSchedule).save({
            workId: work.id,
            userId: USER,
            cadence: row.cadence,
            status: 'active',
            nextRunAt: new Date(row.next),
        } as WorkSchedule);
        const from = new Date('9000-09-10T00:00:00.000Z');
        const to = new Date('9000-09-11T00:00:00.000Z');

        const updates = await read({ from, to }, { sourceType: 'work_schedule' });
        expect(updates.outcomes).toHaveLength(row.times);
        expect(updates.outcomes[0]).toBe(`09-10T${row.first} upcoming`);

        const syncs = await read({ from, to }, { sourceType: 'data_sync' });
        expect(syncs.outcomes).toHaveLength(288);
        expect(syncs.outcomes[0]).toBe('09-10T00:02 upcoming');
    });

    it('stops at 500 times of one schedule and at 2,000 in all, and the rare ones come first', async () => {
        for (let index = 0; index < 5; index += 1) {
            await saveAgent({
                id: `bbbbbbbb-bbbb-4bbb-8bbb-00000000000${index}`,
                heartbeatCadence: '*/5 * * * *',
                nextHeartbeatAt: new Date('2026-09-16T12:05:00.000Z'),
            });
        }
        await saveAgent();
        const { calendar } = await read();
        expect(calendar.occurrences).toHaveLength(2_000);
        const daily = calendar.occurrences.filter((one) => one.scheduleId.endsWith(AGENT));
        expect(daily).toHaveLength(7);
        expect(calendar.truncated.map((one) => one.shown)).toEqual([500, 500, 500, 493, 0]);
        expect(calendar.schedules).toHaveLength(6);
    });

    it('takes the past syncs of a Work from Activity, only the ones of its schedule', async () => {
        const work = await repo(Work).save({
            userId: USER,
            name: 'Garden guide',
            slug: 'garden-guide',
            description: 'Plants',
            syncIntervalMinutes: 1440,
            lastPolledAt: new Date('2026-09-16T08:00:00.000Z'),
        } as Work);
        const saveSync = (at: string, actionType: ActivityActionType, details: object) =>
            repo(ActivityLog).save({
                userId: USER,
                workId: work.id,
                actionType,
                action: 'data-sync',
                status: ActivityStatus.COMPLETED,
                summary: 'sync',
                details,
                createdAt: new Date(at),
            } as ActivityLog);
        const { DATA_SYNC_FAILED, DATA_SYNC_SKIPPED, DATA_SYNC_SUCCESS } = ActivityActionType;
        await saveSync('2026-09-14T08:00:00.000Z', DATA_SYNC_FAILED, { source: 'poll' });
        await saveSync('2026-09-14T10:00:00.000Z', DATA_SYNC_SUCCESS, { source: 'manual' });
        const skipped = (reason: string) => ({ source: 'poll', reason });
        await saveSync('2026-09-15T08:00:00.000Z', DATA_SYNC_SKIPPED, skipped('no-changes'));
        await saveSync('2026-09-16T08:00:00.000Z', DATA_SYNC_SKIPPED, skipped('retry-backoff'));
        const { outcomes } = await read();
        expect(outcomes).toEqual([
            '09-14T08:00 failed',
            '09-15T08:00 ran',
            '09-16T08:00 did-not-run',
            '09-17T08:00 upcoming',
            '09-18T08:00 upcoming',
            '09-19T08:00 upcoming',
            '09-20T08:00 upcoming',
        ]);
    });

    it('answers only for the workspace and the person that ask, with the filters of the list', async () => {
        await saveAgent();
        await saveAgent({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001', userId: OTHER_USER });
        await saveAgent({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000002', organizationId: ORG });
        await saveRun('2026-09-14T09:00:00.000Z', { userId: OTHER_USER });

        const { calendar, outcomes } = await read();
        expect(calendar.schedules.map((one) => one.id)).toEqual([`agent_heartbeat:${AGENT}`]);
        expect(outcomes[0]).toBe('09-14T09:00 unknown');

        const filtered = await read(WEEK, { sourceType: 'mission_tick' });
        expect(filtered.outcomes).toEqual([]);
        const byName = await read(WEEK, { q: 'inbox' });
        expect(byName.outcomes).toHaveLength(7);
    });

    it('refuses more than 92 days before it reads anything', async () => {
        const spy = jest.spyOn(reader, 'read');
        const from = new Date('2026-09-01T00:00:00.000Z');
        const after = (days: number) => new Date(from.getTime() + days * 86_400_000);
        await expect(service.getCalendar(SCOPE, { from, to: after(93) })).rejects.toMatchObject({
            response: {
                code: 'CALENDAR_RANGE_TOO_WIDE',
                message: 'Calendar shows up to 92 days at a time.',
            },
        });
        await expect(service.getCalendar(SCOPE, { from, to: from })).rejects.toMatchObject({
            response: { code: 'CALENDAR_RANGE_INVALID' },
        });
        const noDay = new Date('2026-W38-1');
        await expect(service.getCalendar(SCOPE, { from: noDay, to: from })).rejects.toMatchObject({
            response: { code: 'CALENDAR_RANGE_INVALID' },
        });
        expect(spy).not.toHaveBeenCalled();
        await expect(service.getCalendar(SCOPE, { from, to: after(92) })).resolves.toBeDefined();
    });
});
