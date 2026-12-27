import { DataSource } from 'typeorm';
import { ActivityLog } from '@src/entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '@src/entities/activity-log.types';
import { ENTITIES } from '../_entities-inventory';
import { AGENT_VISIBLE_ACTIVITY_TYPES } from '../../agents/agent-tools-activity';
import { ActivityLogRepository } from './activity-log.repository';

/** What `getActivity` reads, on a real (in-memory) better-sqlite3 database. */
describe('ActivityLogRepository.findByWork for an Agent (integration)', () => {
    const OWNER = '11111111-1111-4111-8111-111111111111';
    const MEMBER = '22222222-2222-4222-8222-222222222222';
    const WORK = '33333333-3333-4333-8333-333333333333';
    const OTHER_WORK = '44444444-4444-4444-8444-444444444444';
    let dataSource: DataSource;
    let activityLogs: ActivityLogRepository;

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

        const rows: Array<[ActivityActionType, string, string, string, string]> = [
            [ActivityActionType.DEPLOYMENT, 'Deployed the site', OWNER, WORK, '09:00'],
            [ActivityActionType.ITEM_ADDED, 'Added Voice', MEMBER, WORK, '10:00'],
            [ActivityActionType.MEMBER_INVITED, 'Invited lena@example.com', OWNER, WORK, '10:10'],
            [ActivityActionType.TASK_CREATED, 'Created a Task', MEMBER, WORK, '10:20'],
            [ActivityActionType.DEPLOYMENT, 'Deployed another site', OWNER, OTHER_WORK, '10:30'],
        ];
        const repository = dataSource.getRepository(ActivityLog);
        for (const [actionType, summary, userId, workId, time] of rows) {
            await repository.save(
                repository.create({
                    actionType,
                    summary,
                    userId,
                    workId,
                    action: actionType,
                    status: ActivityStatus.COMPLETED,
                    createdAt: new Date(`2026-12-24T${time}:00.000Z`),
                }),
            );
        }
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    const summariesOf = async (options: { dateFrom?: Date; limit?: number }): Promise<string[]> => {
        const { activities } = await activityLogs.findByWork({
            workId: WORK,
            actionType: AGENT_VISIBLE_ACTIVITY_TYPES,
            ...options,
        });
        return activities.map((row) => row.summary);
    };

    it('gives the rows of every member about the Work, newest first, and none about people or Tasks', async () => {
        expect(await summariesOf({})).toEqual(['Added Voice', 'Deployed the site']);
    });

    it('starts at the given moment', async () => {
        const dateFrom = new Date('2026-12-24T09:30:00.000Z');
        expect(await summariesOf({ dateFrom })).toEqual(['Added Voice']);
    });

    it('stops at the given number', async () => {
        expect(await summariesOf({ limit: 1 })).toEqual(['Added Voice']);
    });
});
