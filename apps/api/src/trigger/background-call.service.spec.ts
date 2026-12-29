jest.mock('@ever-works/agent/cache', () => ({
    CACHE_MANAGER: 'CACHE_MANAGER',
    DistributedTaskLockService: class DistributedTaskLockService {},
}));

import { ConflictException, Logger } from '@nestjs/common';
import type { Cache, DistributedTaskLockService } from '@ever-works/agent/cache';
import { BackgroundCallService } from './background-call.service';

/**
 * The worker gives up on a request after 45 seconds and the work goes on without it. So an ask is
 * answered in time whatever the work does, and the work runs once per call id.
 */

/** The lock's contract: one holder at a time, and a holder that died is gone. */
class LockTable {
    private readonly held = new Set<string>();

    async runExclusive<T>(key: string, fn: () => Promise<T>) {
        if (this.held.has(key)) return { acquired: false };
        this.held.add(key);
        try {
            return { acquired: true, result: await fn() };
        } finally {
            this.held.delete(key);
        }
    }

    async isLocked(key: string): Promise<boolean> {
        return this.held.has(key);
    }

    holderDied(key: string): void {
        this.held.delete(key);
    }
}

/** What the database cache does to a value: it comes back as JSON. */
class CacheTable {
    private readonly rows = new Map<string, string>();

    async get<T>(key: string): Promise<T | undefined> {
        const row = this.rows.get(key);
        return row === undefined ? undefined : (JSON.parse(row) as T);
    }

    async set(key: string, value: unknown): Promise<void> {
        this.rows.set(key, JSON.stringify(value));
    }

    async del(key: string): Promise<boolean> {
        return this.rows.delete(key);
    }

    content(): string {
        return [...this.rows.values()].join('\n');
    }
}

const LOCK_KEY = 'kb-embed:work-coffee:doc-menu';

describe('BackgroundCallService', () => {
    let locks: LockTable;
    let cache: CacheTable;
    let service: BackgroundCallService;
    let finish: (answer: string) => void;
    let run: jest.Mock<Promise<string>, []>;

    const apiProcess = () =>
        new BackgroundCallService(
            locks as unknown as DistributedTaskLockService,
            cache as unknown as Cache,
        );
    const ask = (callId = 'attempt-1', on = service) => on.ask({ callId, lockKey: LOCK_KEY, run });
    const askUntilTheRequestEnds = async (callId?: string, on?: BackgroundCallService) => {
        const answer = ask(callId, on);
        await jest.advanceTimersByTimeAsync(20_000);
        return answer;
    };

    beforeEach(() => {
        jest.useFakeTimers();
        locks = new LockTable();
        cache = new CacheTable();
        service = apiProcess();
        run = jest.fn(
            () =>
                new Promise<string>((resolve) => {
                    finish = resolve;
                }),
        );
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('answers short work in the first ask', async () => {
        run.mockResolvedValue('embedded');

        await expect(ask()).resolves.toEqual({ status: 'done', result: 'embedded' });
    });

    it('answers "running" in time, and the outcome to a later ask, with one run', async () => {
        await expect(askUntilTheRequestEnds()).resolves.toEqual({ status: 'running' });
        await expect(ask()).resolves.toEqual({ status: 'running' });

        finish('embedded');
        await jest.advanceTimersByTimeAsync(0);

        await expect(ask()).resolves.toEqual({ status: 'done', result: 'embedded' });
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('answers the outcome on another API process too', async () => {
        await askUntilTheRequestEnds();
        finish('embedded');
        await jest.advanceTimersByTimeAsync(0);

        await expect(ask('attempt-1', apiProcess())).resolves.toEqual({
            status: 'done',
            result: 'embedded',
        });
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('gives a failure and its reason to every ask of the attempt, and runs again for the next', async () => {
        run.mockRejectedValueOnce(new Error('the provider answered 503'));
        const failed = { status: 'failed', message: 'the provider answered 503' };

        await expect(ask()).resolves.toEqual(failed);
        await expect(ask()).resolves.toEqual(failed);
        expect(run).toHaveBeenCalledTimes(1);

        run.mockResolvedValueOnce('embedded');
        await expect(ask('attempt-2')).resolves.toEqual({ status: 'done', result: 'embedded' });
    });

    it('keeps a key the provider echoes out of the answer, the cache and the log', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        run.mockRejectedValue(
            new Error('Embedding call failed: Incorrect API key provided: sk-proj-****wxyz.'),
        );

        const answer = await ask();

        expect(answer).toEqual({
            status: 'failed',
            message: expect.stringContaining('Embedding call failed: Incorrect API key provided'),
        });
        const written = [JSON.stringify(answer), cache.content(), ...warn.mock.calls.flat()];
        warn.mockRestore();
        expect(written).toHaveLength(3);
        for (const text of written) {
            expect(text).not.toContain('sk-proj');
            expect(text).not.toContain('wxyz');
        }
    });

    it('never runs the same thing twice at a time', async () => {
        await askUntilTheRequestEnds('attempt-1');

        await expect(ask('attempt-2')).resolves.toEqual({ status: 'running' });
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('starts work again that was lost to a restart of the API', async () => {
        await askUntilTheRequestEnds();
        locks.holderDied(LOCK_KEY);
        run.mockResolvedValueOnce('embedded');

        await expect(ask('attempt-1', apiProcess())).resolves.toEqual({
            status: 'done',
            result: 'embedded',
        });
    });

    it('tells the worker when the lock itself cannot be read', async () => {
        jest.spyOn(locks, 'runExclusive').mockRejectedValue(new Error('no connection'));

        await expect(ask()).rejects.toThrow('no connection');
        expect(run).not.toHaveBeenCalled();
    });

    it('says which status an error has on an ordinary request', async () => {
        run.mockRejectedValue(new ConflictException('the branch moved'));

        await expect(ask()).resolves.toEqual({
            status: 'failed',
            message: 'the branch moved',
            httpStatus: 409,
        });
    });

    it('answers an outcome the cache would not take from its own memory', async () => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        jest.spyOn(cache, 'set').mockResolvedValue(undefined);
        run.mockResolvedValue('embedded');
        await askUntilTheRequestEnds();

        await expect(ask()).resolves.toEqual({ status: 'done', result: 'embedded' });
        expect(run).toHaveBeenCalledTimes(1);
    });

    describe('for work that may start only once', () => {
        const askOnce = (callId: string, on = service) =>
            on.ask({ callId, lockKey: LOCK_KEY, run, startsAgain: false });
        const startAndWait = async (callId: string) => {
            const answer = askOnce(callId);
            await jest.advanceTimersByTimeAsync(20_000);
            return answer;
        };
        const finishWith = async (answer: string) => {
            finish(answer);
            await jest.advanceTimersByTimeAsync(0);
        };

        beforeEach(() => {
            jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('says "lost" when its API process went away, on any process, and never runs it again', async () => {
            await startAndWait('attempt-1');
            await expect(askOnce('attempt-1', apiProcess())).resolves.toEqual({
                status: 'running',
            });
            locks.holderDied(LOCK_KEY);

            await expect(askOnce('attempt-1', apiProcess())).resolves.toEqual({ status: 'lost' });
            await expect(askOnce('attempt-1')).resolves.toEqual({ status: 'lost' });
            await expect(askOnce('attempt-2')).resolves.toEqual({ status: 'lost' });
            expect(run).toHaveBeenCalledTimes(1);
        });

        it('names the call at work to another one, which then hears its outcome', async () => {
            await startAndWait('attempt-1');

            await expect(askOnce('attempt-2', apiProcess())).resolves.toEqual({
                status: 'running',
                callId: 'attempt-1',
            });
            await finishWith('written');

            await expect(askOnce('attempt-1', apiProcess())).resolves.toEqual({
                status: 'done',
                result: 'written',
            });
            expect(run).toHaveBeenCalledTimes(1);
        });

        it('gives a finished result to a job that began again, and runs again after a failure', async () => {
            const askFor = (callId: string, resultKey: string) =>
                service.ask({ callId, lockKey: LOCK_KEY, run, startsAgain: false, resultKey });
            run.mockResolvedValue('nine files changed');

            await askFor('attempt-1', 'turn-1');
            const again = await askFor('attempt-2', 'turn-1');

            expect(again).toEqual({ status: 'done', result: 'nine files changed' });
            expect(run).toHaveBeenCalledTimes(1);

            run.mockRejectedValueOnce(new Error('the provider answered 503'));
            await askFor('attempt-2', 'turn-2');
            await askFor('attempt-3', 'turn-2');

            expect(run).toHaveBeenCalledTimes(3);
        });

        it('starts the next call once the one before it has ended', async () => {
            await startAndWait('attempt-1');
            await finishWith('written');
            run.mockResolvedValueOnce('repaired');

            await expect(askOnce('attempt-2')).resolves.toEqual({
                status: 'done',
                result: 'repaired',
            });
        });

        it('does not start what it cannot write down as started', async () => {
            jest.spyOn(cache, 'set').mockResolvedValue(undefined);

            await expect(askOnce('attempt-1')).rejects.toThrow('could not be written down');
            expect(run).not.toHaveBeenCalled();
        });
    });
});
