import { DataSource } from 'typeorm';
import { BudgetOwnerType } from '@src/entities/_types';
import { PluginUsageEvent } from '@src/entities/plugin-usage-event.entity';
import { ENTITIES } from '../_entities-inventory';
import { PluginUsageRepository } from './plugin-usage.repository';

/** The spend of one Mission per month, against better-sqlite3 so the sums are the real SQL. */
describe('PluginUsageRepository — spend of an owner per period (integration)', () => {
    let dataSource: DataSource;
    let usage: PluginUsageRepository;

    const USER = '11111111-1111-4111-8111-111111111111';
    const WORK = '33333333-3333-4333-8333-333333333333';
    const MISSION = '66666666-6666-4666-8666-666666666666';
    const OTHER_MISSION = '77777777-7777-4777-8777-777777777777';

    const start = (month: string) => new Date(`2026-${month}-01T00:00:00.000Z`);
    const PERIODS = [
        { start: start('07'), end: start('08') },
        { start: start('08'), end: start('09') },
        { start: start('09'), end: start('10') },
    ];

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        usage = new PluginUsageRepository(dataSource.getRepository(PluginUsageEvent));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(PluginUsageEvent).clear();
    });

    function spend(costCents: number, at: string, overrides: Partial<PluginUsageEvent> = {}) {
        const repository = dataSource.getRepository(PluginUsageEvent);
        return repository.save(
            repository.create({
                workId: WORK,
                userId: USER,
                missionId: MISSION,
                pluginId: 'provider',
                capability: 'ai',
                units: 1,
                costCents,
                currency: 'usd',
                occurredAt: new Date(at),
                ...overrides,
            } as Partial<PluginUsageEvent>),
        );
    }

    it('sums each month by itself, in order, and agrees with the total of a month', async () => {
        await spend(100, '2026-06-30T23:59:59.000Z');
        await spend(5, '2026-07-01T00:00:00.000Z');
        await spend(7, '2026-07-31T23:59:59.000Z');
        await spend(40, '2026-09-10T12:00:00.000Z');
        await spend(2, '2026-09-11T12:00:00.000Z', {
            missionId: null,
            ownerType: BudgetOwnerType.MISSION,
            ownerId: MISSION,
        });
        await spend(900, '2026-09-10T12:00:00.000Z', { missionId: OTHER_MISSION });
        await spend(100, '2026-10-01T00:00:00.000Z');

        const spends = await usage.getSpendCentsForOwnerByPeriod('mission', MISSION, PERIODS);

        expect(spends).toEqual([12, 0, 42]);
        await expect(
            usage.getTotalSpendCentsForOwner('mission', MISSION, start('09'), start('10')),
        ).resolves.toBe(spends[2]);
    });

    it('answers zeros for a Mission that never spent', async () => {
        await expect(
            usage.getSpendCentsForOwnerByPeriod('mission', MISSION, PERIODS),
        ).resolves.toEqual([0, 0, 0]);
    });
});
