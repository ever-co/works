jest.mock('../generators/data-generator/data-repository', () => ({
    DataRepository: { create: jest.fn() },
}));

import 'reflect-metadata';
import { DataSource, Repository } from 'typeorm';
import { DistributedTaskLockService } from '../cache';
import { CacheEntry } from '../entities/cache.entity';
import { DataRepository } from '../generators/data-generator/data-repository';
import { expectPullAfterTheSave } from '../utils/__tests__/hold-turn.fixture';
import { ComparisonGenerationService } from './comparison-generation.service';

const ITEMS = [
    { slug: 'watering-can', name: 'Watering Can', category: 'tools' },
    { slug: 'garden-hose', name: 'Garden Hose', category: 'tools' },
];
const ALREADY_RUNNING = expect.objectContaining({ status: 'skipped', reason: 'already_running' });

describe('ComparisonGenerationService: one comparison per Work at a time', () => {
    let dataSource: DataSource;
    let locks: Repository<CacheEntry>;
    let service: ComparisonGenerationService;
    let search: jest.Mock;
    let cloneOrPull: jest.Mock;
    let stopSearching: () => void;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [CacheEntry],
            synchronize: true,
        });
        await dataSource.initialize();
        locks = dataSource.getRepository(CacheEntry);

        jest.mocked(DataRepository.create).mockResolvedValue({
            getConfig: jest.fn().mockResolvedValue({}),
            getItems: jest.fn().mockResolvedValue(ITEMS),
        } as unknown as DataRepository);

        // The first step of writing a comparison. It hangs until the test lets it go on.
        const searching = new Promise<void>((resolve) => {
            stopSearching = resolve;
        });
        search = jest.fn(async () => {
            await searching;
            throw new Error('stopped by the test');
        });

        cloneOrPull = jest.fn().mockResolvedValue('/tmp/work-1');
        service = new ComparisonGenerationService(
            { askJson: jest.fn().mockRejectedValue(new Error('stopped by the test')) } as any,
            { search } as any,
            { extractContent: jest.fn().mockResolvedValue(null) } as any,
            { cloneOrPull } as any,
            { getPrompt: jest.fn(async (_key: string, fallback: string) => fallback) } as any,
            {
                findById: jest.fn().mockResolvedValue({
                    id: 'work-1',
                    userId: 'user-1',
                    name: 'Balcony Gardens',
                    gitProvider: 'github',
                    getRepoOwner: () => 'marie',
                    getDataRepo: () => 'balcony-gardens-data',
                }),
            } as any,
            { createEntry: jest.fn() } as any,
            {
                findByWorkAndPlugin: jest
                    .fn()
                    .mockResolvedValue({ settings: { min_items_for_comparison: 2 } }),
            } as any,
            {
                ensureCanEdit: jest.fn().mockResolvedValue({}),
                ensureCanView: jest.fn().mockResolvedValue({}),
            } as any,
            new DistributedTaskLockService(locks),
        );
    });

    afterEach(async () => {
        jest.useRealTimers();
        stopSearching();
        await dataSource.destroy();
    });

    const untilSearching = async () => {
        while (search.mock.calls.length === 0) {
            await new Promise((resolve) => setImmediate(resolve));
        }
    };

    const endOf = async (run: Promise<unknown>) => {
        stopSearching();
        await expect(run).rejects.toThrow('stopped by the test');
    };

    type Read = [string, () => Promise<unknown>];
    const reads: Read[] = [
        ['the list', () => service.listComparisons('work-1', 'user-1')],
        ['one comparison', () => service.getComparison('work-1', 'user-1', 'can-vs-hose')],
        ['the number left', () => service.getRemainingCount('work-1', 'user-1')],
        ['the next pair', () => service.generateNextComparison('work-1', 'user-1')],
        [
            'a pair somebody chose',
            () =>
                service.generateManualComparison('work-1', 'user-1', 'watering-can', 'garden-hose'),
        ],
    ];

    it.each(reads)('reads %s only once the save in the same copy is done', async (_name, read) => {
        stopSearching();

        await expectPullAfterTheSave(
            { providerId: 'github', owner: 'marie', repo: 'balcony-gardens-data' },
            cloneOrPull,
            read,
        );
    });

    it('refuses a second one while the first is being written, and names the reason', async () => {
        const first = service.generateNextComparison('work-1', 'user-1');
        await untilSearching();

        await expect(service.generateNextComparison('work-1', 'user-1')).resolves.toEqual(
            ALREADY_RUNNING,
        );
        await expect(
            service.generateManualComparison('work-1', 'user-1', 'watering-can', 'garden-hose'),
        ).resolves.toEqual(ALREADY_RUNNING);

        await endOf(first);
    });

    it('frees the Work when the comparison ends with an error', async () => {
        const first = service.generateManualComparison(
            'work-1',
            'user-1',
            'watering-can',
            'garden-hose',
        );
        await untilSearching();
        await expect(locks.count()).resolves.toBe(1);

        await endOf(first);

        await expect(locks.count()).resolves.toBe(0);
    });

    it('keeps a Work for a few minutes only, so a crash does not block it for long', async () => {
        const first = service.generateNextComparison('work-1', 'user-1');
        await untilSearching();

        const [lock] = await locks.find();
        const minutesLeft = (Number(lock.expiresAt) - Date.now()) / 60_000;
        expect(minutesLeft).toBeGreaterThan(4);
        expect(minutesLeft).toBeLessThanOrEqual(5);

        await endOf(first);
    });

    describe('a comparison that takes longer than the lock lasts', () => {
        const MINUTE = 60_000;

        beforeEach(() => {
            jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
        });

        it('keeps its lock, because the lock is renewed', async () => {
            const first = service.generateNextComparison('work-1', 'user-1');
            await untilSearching();

            await jest.advanceTimersByTimeAsync(45 * MINUTE);

            await expect(service.generateNextComparison('work-1', 'user-1')).resolves.toEqual(
                ALREADY_RUNNING,
            );
            await endOf(first);
        });

        it('keeps its lock when the database is away for one renewal', async () => {
            const first = service.generateNextComparison('work-1', 'user-1');
            await untilSearching();
            const renewal = jest.spyOn(locks, 'createQueryBuilder').mockImplementationOnce(() => {
                throw new Error('the database is away');
            });

            await jest.advanceTimersByTimeAsync(6 * MINUTE);

            expect(renewal.mock.results[0].type).toBe('throw');
            await expect(service.generateNextComparison('work-1', 'user-1')).resolves.toEqual(
                ALREADY_RUNNING,
            );
            await endOf(first);
        });
    });
});
