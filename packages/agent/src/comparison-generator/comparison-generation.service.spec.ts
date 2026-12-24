jest.mock('../generators/data-generator/data-repository', () => ({
    DataRepository: { create: jest.fn() },
}));

import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { DistributedTaskLockService } from '../cache';
import { CacheEntry } from '../entities/cache.entity';
import { DataRepository } from '../generators/data-generator/data-repository';
import { ComparisonGenerationService } from './comparison-generation.service';

const ITEMS = [
    { slug: 'watering-can', name: 'Watering Can', category: 'tools' },
    { slug: 'garden-hose', name: 'Garden Hose', category: 'tools' },
];
const ALREADY_RUNNING = expect.objectContaining({ status: 'skipped', reason: 'already_running' });

describe('ComparisonGenerationService: one comparison per Work at a time', () => {
    let dataSource: DataSource;
    let service: ComparisonGenerationService;
    let search: jest.Mock;
    let stopSearching: () => void;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [CacheEntry],
            synchronize: true,
        });
        await dataSource.initialize();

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

        service = new ComparisonGenerationService(
            { askJson: jest.fn().mockRejectedValue(new Error('stopped by the test')) } as any,
            { search } as any,
            { extractContent: jest.fn().mockResolvedValue(null) } as any,
            { cloneOrPull: jest.fn().mockResolvedValue('/tmp/work-1') } as any,
            { getPrompt: jest.fn(async (_key: string, fallback: string) => fallback) } as any,
            {
                findById: jest.fn().mockResolvedValue({
                    id: 'work-1',
                    userId: 'user-1',
                    name: 'Balcony Gardens',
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
            { ensureCanEdit: jest.fn().mockResolvedValue({}) } as any,
            new DistributedTaskLockService(dataSource.getRepository(CacheEntry)),
        );
    });

    afterEach(async () => {
        stopSearching();
        await dataSource.destroy();
    });

    const untilSearching = async () => {
        while (search.mock.calls.length === 0) {
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
    };

    const endOf = async (run: Promise<unknown>) => {
        stopSearching();
        await expect(run).rejects.toThrow('stopped by the test');
    };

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

    it('takes the next one as soon as the first has ended', async () => {
        const first = service.generateManualComparison(
            'work-1',
            'user-1',
            'watering-can',
            'garden-hose',
        );
        await untilSearching();
        await endOf(first);

        await expect(service.generateNextComparison('work-1', 'user-1')).rejects.toThrow(
            'stopped by the test',
        );
    });

    it('keeps a Work for a few minutes only, so a crash does not block it for long', async () => {
        const first = service.generateNextComparison('work-1', 'user-1');
        await untilSearching();

        const [lock] = await dataSource.getRepository(CacheEntry).find();
        const minutesLeft = (Number(lock.expiresAt) - Date.now()) / 60_000;
        expect(minutesLeft).toBeGreaterThan(4);
        expect(minutesLeft).toBeLessThanOrEqual(5);

        await endOf(first);
    });
});
