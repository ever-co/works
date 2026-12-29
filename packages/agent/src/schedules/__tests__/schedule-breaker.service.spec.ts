import { DataSource } from 'typeorm';
import { ActivityLogService } from '../../activity-log/activity-log.service';
import { ENTITIES } from '../../database/_entities-inventory';
import { ActivityLogRepository } from '../../database/repositories/activity-log.repository';
import { ActivityLog } from '../../entities/activity-log.entity';
import { ScheduleBreakerService } from '../schedule-breaker.service';
import { ScheduleControlService } from '../schedule-control.service';
import { buildScheduleControls } from '../schedule-controls';
import type { ScheduleSourceType, ScheduleView } from '../schedule-view.types';

const OMAR = '11111111-1111-4111-8111-111111111111';
const LENA = '22222222-2222-4222-8222-222222222222';
const ORG = '33333333-3333-4333-8333-333333333333';
const OTHER_ORG = '44444444-4444-4444-8444-444444444444';
const NORA = '55555555-5555-4555-8555-555555555555';
const CTX = { userId: OMAR, tenantId: null, organizationId: ORG };
const FRIDAY = new Date('2026-12-25T18:00:00.000Z');
const WORKSPACE = { scope: 'workspace' } as const;
const CONFIRMED = { confirm: 'PAUSE', now: FRIDAY };

const later = (minutes: number) => new Date(FRIDAY.getTime() + minutes * 60_000);

interface Row extends Partial<ScheduleView> {
    id: string;
    workReadOnly?: boolean;
    updatesSwitchedOff?: boolean;
}

/** The rows of a workspace that the owning services change, as the database would. */
function workspace(rows: Row[]) {
    const state = new Map(rows.map((row) => [row.id, { ...row }]));
    const degraded: ScheduleSourceType[] = [];
    let clock = 0;

    const viewOf = (row: Row): ScheduleView => {
        const [sourceType, ownerId] = row.id.split(':');
        const view = {
            sourceType,
            ownerId,
            ownerType: 'task',
            ownerName: ownerId,
            cadenceRaw: '0 7 * * *',
            status: 'active',
            pausedAt: null,
            agentId: null,
            ...row,
        } as ScheduleView & Row;
        view.enabled = view.status === 'active' && !view.pausedAt;
        view.controls = buildScheduleControls(view);
        return view;
    };
    const set = (id: string, patch: Partial<Row>) => {
        state.set(id, { ...state.get(id), ...patch });
    };
    const pause = async (id: string) => {
        clock += 1;
        set(id, { status: 'paused', pausedAt: new Date(FRIDAY.getTime() + clock).toISOString() });
    };
    const resume = async (id: string) => set(id, { status: 'active', pausedAt: null });
    const owner = (sourceType: ScheduleSourceType) => ({
        pause: jest.fn((id: string) => pause(`${sourceType}:${id}`)),
        resume: jest.fn((id: string) => resume(`${sourceType}:${id}`)),
    });
    const tasks = owner('recurring_task');
    const heartbeats = owner('agent_heartbeat');
    const missions = owner('mission_tick');
    const works = owner('work_schedule');

    return {
        state,
        degraded,
        set,
        pause,
        tasks,
        works,
        statusOf: (id: string) => state.get(id)?.status ?? 'active',
        schedules: {
            getTimedSchedules: jest.fn(async (_scope: unknown, filters: { agentId?: string }) => {
                const views = [...state.values()].map(viewOf);
                const wanted = views.filter(
                    (view) => !filters.agentId || view.agentId === filters.agentId,
                );
                return { schedules: wanted.map((view) => ({ view })), degraded: [...degraded] };
            }),
        },
        services: [
            {
                pauseRecurrence: (_user: string, id: string) => tasks.pause(id),
                resumeRecurrence: (_user: string, id: string) => tasks.resume(id),
            },
            {
                pauseHeartbeat: (_user: string, id: string) => heartbeats.pause(id),
                resumeHeartbeat: (_user: string, id: string) => heartbeats.resume(id),
            },
            undefined,
            undefined,
            {
                pause: (_user: string, id: string) => missions.pause(id),
                resume: (_user: string, id: string) => missions.resume(id),
            },
            undefined,
            undefined,
            undefined,
            { pauseUpdates: works.pause, resumeUpdates: works.resume },
        ],
    };
}

describe('ScheduleBreakerService', () => {
    let dataSource: DataSource;
    let activityLog: ActivityLogService;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        const repository = new ActivityLogRepository(dataSource.getRepository(ActivityLog));
        activityLog = new ActivityLogService(repository, undefined, undefined);
    });

    beforeEach(() => dataSource.getRepository(ActivityLog).clear());

    afterAll(() => dataSource.destroy());

    function build(rows: Row[], inFlight = 0) {
        const place = workspace(rows);
        const controls = new ScheduleControlService(
            place.schedules as never,
            ...(place.services as never[]),
        );
        const runs = { countLedger: jest.fn().mockResolvedValue(inFlight) };
        const breaker = new ScheduleBreakerService(
            place.schedules as never,
            controls,
            runs as never,
            activityLog,
        );
        return { place, runs, breaker };
    }

    const entries = () => dataSource.getRepository(ActivityLog).find();

    const MIXED: Row[] = [
        { id: 'recurring_task:report', agentId: NORA, agentName: 'Nora' },
        { id: 'recurring_task:digest' },
        { id: `agent_heartbeat:${NORA}`, agentId: NORA, agentName: 'Nora' },
        { id: 'mission_tick:growth' },
        { id: 'recurring_task:resting', status: 'paused', pausedAt: '2026-12-01T08:00:00.000Z' },
        { id: 'data_sync:catalog' },
        { id: 'work_schedule:shared', workReadOnly: true },
    ];

    it('says exactly what a pause of the workspace would do, and writes nothing', async () => {
        const { breaker, place } = build(MIXED, 3);

        await expect(breaker.preview(CTX, WORKSPACE, FRIDAY)).resolves.toMatchObject({
            count: 4,
            includesHeartbeat: true,
            missionCount: 1,
            leftOutCount: 2,
            inFlightRunCount: 3,
            tooMany: false,
        });
        expect(place.tasks.pause).not.toHaveBeenCalled();
        await expect(entries()).resolves.toHaveLength(0);
    });

    it('does not count an update that the server does not run', async () => {
        const { breaker } = build([
            { id: 'recurring_task:digest' },
            { id: 'work_schedule:guide', updatesSwitchedOff: true },
        ]);

        const preview = await breaker.preview(CTX, WORKSPACE, FRIDAY);

        expect(preview).toMatchObject({ count: 1, leftOutCount: 0 });
    });

    it('pauses all that is on and this person may pause, with one entry in Activity', async () => {
        const { breaker, place } = build(MIXED);

        const result = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);

        expect(result).toMatchObject({ pausedCount: 4, skipped: 2, includedHeartbeat: true });
        expect(result.undoUntil).toBe(later(15).toISOString());
        expect(place.statusOf('recurring_task:report')).toBe('paused');
        expect(place.statusOf('mission_tick:growth')).toBe('paused');
        expect(place.statusOf('data_sync:catalog')).toBe('active');
        expect(place.works.pause).not.toHaveBeenCalled();
        const [entry, ...others] = await entries();
        expect(others).toHaveLength(0);
        expect(entry.summary).toBe('Paused 4 schedules of the workspace');
        expect(Object.keys(entry.details.paused)).not.toContain('recurring_task:resting');
    });

    it('needs the typed word for the workspace and none for one agent', async () => {
        const { breaker, place } = build(MIXED);

        await expect(
            breaker.pauseAll(CTX, WORKSPACE, { confirm: 'pause', now: FRIDAY }),
        ).rejects.toMatchObject({ response: { code: 'SCHEDULE_CONFIRMATION_REQUIRED' } });

        const nora = { scope: 'agent', agentId: NORA } as const;
        const result = await breaker.pauseAll(CTX, nora, { now: FRIDAY });
        expect(result).toMatchObject({ pausedCount: 2, agentName: 'Nora' });
        expect(place.statusOf('recurring_task:digest')).toBe('active');
    });

    it('refuses more than 500 before anything is written', async () => {
        const rows = Array.from({ length: 501 }, (_, index) => ({
            id: `recurring_task:t${index}`,
        }));
        const { breaker, place } = build(rows);

        await expect(breaker.pauseAll(CTX, WORKSPACE, CONFIRMED)).rejects.toMatchObject({
            response: { code: 'SCHEDULE_SCOPE_TOO_LARGE', count: 501, limit: 500 },
        });
        expect(place.tasks.pause).not.toHaveBeenCalled();
        await expect(entries()).resolves.toHaveLength(0);
    });

    it('goes on when one schedule cannot be paused, and does not promise its undo', async () => {
        const { breaker, place } = build(MIXED);
        place.tasks.pause.mockRejectedValueOnce(new Error('no answer'));

        const result = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);

        expect(result).toMatchObject({ pausedCount: 3, skipped: 3 });
        const [entry] = await entries();
        expect(Object.keys(entry.details.paused)).not.toContain('recurring_task:report');
    });

    it('pauses nothing when the entry that holds the list cannot be written', async () => {
        const { breaker, place } = build(MIXED);
        jest.spyOn(activityLog, 'log').mockRejectedValueOnce(new Error('database is away'));

        await expect(breaker.pauseAll(CTX, WORKSPACE, CONFIRMED)).rejects.toThrow('away');
        expect(place.tasks.pause).not.toHaveBeenCalled();
    });

    it('resumes exactly the paused ones and leaves out what was changed since', async () => {
        const { breaker, place } = build(MIXED);
        const { bulkActionId } = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);
        // Resumed and paused again by hand: it is paused, and still not the breaker's any more.
        await place.pause('recurring_task:digest');
        place.state.delete('mission_tick:growth');

        await expect(breaker.undo(CTX, bulkActionId, later(14))).resolves.toEqual({
            bulkActionId,
            restored: 2,
            skipped: 2,
            skippedReasons: { changed: 1, removed: 1 },
        });
        expect(place.statusOf('recurring_task:report')).toBe('active');
        expect(place.statusOf('recurring_task:digest')).toBe('paused');
        expect(place.statusOf('recurring_task:resting')).toBe('paused');
        const summaries = (await entries()).map((entry) => entry.summary);
        expect(summaries).toContain('Resumed 2 of 4 schedules paused together');
    });

    it('undoes once, and not after 15 minutes', async () => {
        const { breaker } = build(MIXED);
        const first = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);

        await expect(breaker.undo(CTX, first.bulkActionId, later(16))).rejects.toMatchObject({
            response: { code: 'UNDO_WINDOW_CLOSED' },
        });
        await breaker.undo(CTX, first.bulkActionId, later(1));
        await expect(breaker.undo(CTX, first.bulkActionId, later(2))).rejects.toMatchObject({
            response: { code: 'ALREADY_UNDONE' },
        });
    });

    it('keeps the undo when a kind of schedule cannot be read', async () => {
        const { breaker, place } = build(MIXED);
        const { bulkActionId } = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);
        place.degraded.push('recurring_task');

        await expect(breaker.undo(CTX, bulkActionId, later(1))).rejects.toMatchObject({
            response: { code: 'SCHEDULE_SOURCES_UNAVAILABLE' },
        });
        place.degraded.length = 0;
        await expect(breaker.undo(CTX, bulkActionId, later(2))).resolves.toMatchObject({
            restored: 4,
        });
    });

    it('answers another person and another workspace like a pause that does not exist', async () => {
        const { breaker } = build(MIXED);
        const { bulkActionId } = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);

        for (const other of [
            { ...CTX, userId: LENA },
            { ...CTX, organizationId: OTHER_ORG },
        ]) {
            await expect(breaker.undo(other, bulkActionId, later(1))).rejects.toMatchObject({
                status: 404,
            });
        }
    });

    it('offers the newest pause as long as it can be undone', async () => {
        const { breaker } = build(MIXED);
        await expect(breaker.latest(CTX, FRIDAY)).resolves.toBeNull();
        const { bulkActionId } = await breaker.pauseAll(CTX, WORKSPACE, CONFIRMED);

        await expect(breaker.latest(CTX, later(14))).resolves.toMatchObject({
            bulkActionId,
            pausedCount: 4,
            undoSecondsLeft: 60,
        });
        await expect(
            breaker.latest({ ...CTX, organizationId: null }, later(1)),
        ).resolves.toBeNull();
        await expect(breaker.latest(CTX, later(16))).resolves.toBeNull();
        await breaker.undo(CTX, bulkActionId, later(3));
        await expect(breaker.latest(CTX, later(4))).resolves.toBeNull();
    });
});
