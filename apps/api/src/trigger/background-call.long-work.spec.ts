import { DataSource } from 'typeorm';
import { DistributedTaskLockService, type Cache } from '@ever-works/agent/cache';
import { CacheEntry } from '@ever-works/agent/entities';
import { BackgroundCallService } from './background-call.service';

/**
 * The lock lasts two minutes and an embedding may take longer. Held against the real lock and
 * its table, because a stand-in that never expires cannot show a second run.
 */
describe('BackgroundCallService with work that outlasts its lock', () => {
    const TEN_MINUTES_MS = 10 * 60_000;
    let database: DataSource;
    let outcomes: Map<string, unknown>;

    const apiProcess = () => {
        const locks = new DistributedTaskLockService(database.getRepository(CacheEntry));
        const cache = {
            get: async (key: string) => outcomes.get(key),
            set: async (key: string, value: unknown) => outcomes.set(key, value),
        };
        return new BackgroundCallService(locks, cache as unknown as Cache);
    };

    beforeEach(async () => {
        database = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [CacheEntry],
            synchronize: true,
        });
        await database.initialize();
        outcomes = new Map();
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    });

    afterEach(async () => {
        jest.useRealTimers();
        await database.destroy();
    });

    it('keeps the lock while the work runs, so another API process does not start it again', async () => {
        let finish: (answer: string) => void = () => undefined;
        const run = jest.fn(
            () =>
                new Promise<string>((resolve) => {
                    finish = resolve;
                }),
        );
        const lockKey = 'kb-embed:work-coffee:doc-menu';

        const first = apiProcess().ask({ callId: 'attempt-1', lockKey, run });
        await jest.advanceTimersByTimeAsync(TEN_MINUTES_MS);
        await expect(first).resolves.toEqual({ status: 'running' });

        const second = apiProcess().ask({ callId: 'attempt-2', lockKey, run });
        await jest.advanceTimersByTimeAsync(20_000);
        await expect(second).resolves.toEqual({ status: 'running' });
        expect(run).toHaveBeenCalledTimes(1);

        finish('embedded');
        await jest.advanceTimersByTimeAsync(0);
        await expect(apiProcess().ask({ callId: 'attempt-1', lockKey, run })).resolves.toEqual({
            status: 'done',
            result: 'embedded',
        });
        expect(run).toHaveBeenCalledTimes(1);
    });
});
