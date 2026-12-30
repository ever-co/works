import { DataSource, Repository } from 'typeorm';
import { CacheEntry } from '../entities/cache.entity';
import { DistributedTaskLockService } from './distributed-task-lock.service';

const HOUR = 60 * 60 * 1000;
const LOCK = 'task-lock:nightly-backup';

/**
 * The database writes `createdAt` in its own time zone and without naming it. A server in another
 * zone reads that time shifted, so the tests move `createdAt` by the same number of hours.
 */
const SERVERS = [
    { place: 'Bangkok, seven hours ahead of the database', shift: -7 * HOUR },
    { place: 'Berlin, one hour ahead of the database', shift: -1 * HOUR },
    { place: 'New York, five hours behind the database', shift: 5 * HOUR },
];

describe('DistributedTaskLockService when server and database are in different time zones', () => {
    let dataSource: DataSource;
    let locks: Repository<CacheEntry>;
    let service: DistributedTaskLockService;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [CacheEntry],
            synchronize: true,
        });
        await dataSource.initialize();
        locks = dataSource.getRepository(CacheEntry);
        service = new DistributedTaskLockService(locks);
    });

    afterEach(() => dataSource.destroy());

    async function otherServerHolds(minutesLeft: number, shift: number): Promise<void> {
        const expiresAt = Date.now() + minutesLeft * 60 * 1000;
        await locks.insert({ key: LOCK, value: 'other-server', expiresAt });
        await locks.update({ key: LOCK }, { createdAt: new Date(Date.now() + shift) });
    }

    it.each(SERVERS)('leaves a held lock alone on a server in $place', async ({ shift }) => {
        await otherServerHolds(5, shift);
        const work = jest.fn();

        const run = await service.runExclusive('nightly-backup', work, {
            maxLifetimeMs: HOUR / 2,
        });

        expect(run).toEqual({ acquired: false });
        expect(work).not.toHaveBeenCalled();
        await expect(locks.findOneBy({ key: LOCK })).resolves.toMatchObject({
            value: 'other-server',
        });
    });

    it.each(SERVERS)('takes a lock that is over on a server in $place', async ({ shift }) => {
        await otherServerHolds(-1, shift);

        const run = await service.runExclusive('nightly-backup', async () => 'done');

        expect(run).toEqual({ acquired: true, result: 'done' });
    });
});
