import { DataSource } from 'typeorm';
import { ActivityLog } from '@src/entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '@src/entities/activity-log.types';
import { ENTITIES } from '../_entities-inventory';
import { ActivityLogRepository } from './activity-log.repository';

/**
 * The records behind the Mission page's Activity box, on a real (in-memory) better-sqlite3
 * database: the match is a LIKE on the serialized `details`, which a mocked builder cannot check.
 */
describe('ActivityLogRepository.findMissionEvents (integration)', () => {
    let dataSource: DataSource;
    let activityLogs: ActivityLogRepository;

    const OWNER = '11111111-1111-4111-8111-111111111111';
    const OTHER_USER = '22222222-2222-4222-8222-222222222222';
    const MISSION = '33333333-3333-4333-8333-333333333333';
    const OTHER_MISSION = '44444444-4444-4444-8444-444444444444';
    const NOW = new Date('2026-12-21T12:00:00.000Z');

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
        activityLogs = new ActivityLogRepository(dataSource.getRepository(ActivityLog));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(ActivityLog).clear();
    });

    function seed(
        actionType: ActivityActionType,
        minutesAgo: number,
        overrides: Partial<ActivityLog> = {},
    ): Promise<ActivityLog> {
        const repository = dataSource.getRepository(ActivityLog);
        const row: Partial<ActivityLog> = {
            userId: OWNER,
            actionType,
            action: 'mission',
            status: ActivityStatus.COMPLETED,
            summary: 'Mission',
            details: { missionId: MISSION },
            createdAt: new Date(NOW.getTime() - minutesAgo * 60_000),
            ...overrides,
        };
        return repository.save(repository.create(row));
    }

    const eventsOf = (missionId: string, page: { limit?: number; offset?: number } = {}) =>
        activityLogs.findMissionEvents({
            userId: OWNER,
            missionId,
            actionTypes: [ActivityActionType.MISSION_CREATED, ActivityActionType.MISSION_TICK],
            ...page,
        });

    it("returns this Mission's events, newest first, and nobody else's", async () => {
        const created = await seed(ActivityActionType.MISSION_CREATED, 30);
        const tick = await seed(ActivityActionType.MISSION_TICK, 10, {
            details: { ideasCreated: 3, missionId: MISSION, outcome: 'spawned' },
        });
        await seed(ActivityActionType.MISSION_TICK, 5, { details: { missionId: OTHER_MISSION } });
        await seed(ActivityActionType.MISSION_TICK, 4, { userId: OTHER_USER });
        await seed(ActivityActionType.TASK_CREATED, 3);

        const { activities, total } = await eventsOf(MISSION);

        expect(activities.map((row) => row.id)).toEqual([tick.id, created.id]);
        expect(total).toBe(2);
    });

    it('pages through events of the same second without a gap or a repeat', async () => {
        const seeded: string[] = [];
        for (let index = 0; index < 5; index += 1) {
            const row = await seed(ActivityActionType.MISSION_TICK, 10);
            seeded.push(row.id);
        }

        const first = await eventsOf(MISSION, { limit: 3 });
        const second = await eventsOf(MISSION, { limit: 3, offset: 3 });

        const read = [...first.activities, ...second.activities].map((row) => row.id);
        expect(first.total).toBe(5);
        expect(read.sort()).toEqual(seeded.sort());
    });

    it('reads a wildcard in the id as a plain character', async () => {
        await seed(ActivityActionType.MISSION_CREATED, 30);

        const { total } = await eventsOf('%');

        expect(total).toBe(0);
    });
});
