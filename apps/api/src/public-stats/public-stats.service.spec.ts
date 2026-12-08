// Public statistics — unit spec for the numbers behind `GET /api/public/stats`.
//
// Focus: off means 404 with no query, `own` exists only when Organizations
// are configured, the response is counts and nothing else, the two time-to-
// live windows (2 s for the running counts, 60 s for the totals), one shared
// read for concurrent requests, and the last good numbers through a failed
// read (503 only when there are none).
//
// The agent barrel is stubbed so the spec never drags the entity graph in.
jest.mock('@ever-works/agent/database', () => ({
    AgentRepository: class AgentRepository {},
    AgentRunRepository: class AgentRunRepository {},
}));

import { HttpException, Logger, NotFoundException } from '@nestjs/common';
import type { PublicStatsConfig } from './public-stats.config';
import {
    PUBLIC_STATS_RETRY_MS,
    PUBLIC_STATS_RUNNING_TTL_MS,
    PUBLIC_STATS_TOTALS_TTL_MS,
    PublicStatsService,
} from './public-stats.service';

const ORG_A = '0b7e7c1e-6f6a-4c55-9a4c-1f2b3c4d5e6f';
const ORG_B = '9d3f2a10-1b2c-4d3e-8f4a-5b6c7d8e9f00';
const T0 = new Date('2026-12-08T10:30:00.000Z');

const RUNNING = { all: { runs: 7, agents: 5 }, own: { runs: 2, agents: 2 } };
const STARTED = {
    all: { started: 98_765, finished: 98_700 },
    own: { started: 4_321, finished: 4_300 },
};
const AGENTS = { all: 1_234, own: 12 };

const COUNT_KEYS = ['agents', 'agentsRunning', 'runsRunning', 'runsStarted', 'runsFinished'];

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe('PublicStatsService', () => {
    let runs: { countRunningForPublicStats: jest.Mock; countStartedForPublicStats: jest.Mock };
    let agents: { countExistingForPublicStats: jest.Mock };
    let warn: jest.SpyInstance;

    function build(config: Partial<PublicStatsConfig> = {}): PublicStatsService {
        return new PublicStatsService(
            { enabled: true, ownOrganizationIds: [], warnings: [], ...config },
            runs as never,
            agents as never,
        );
    }

    /** Without own Organizations the repositories answer `own: null`, as the real ones do. */
    function answerWithoutOwn(): void {
        runs.countRunningForPublicStats.mockResolvedValue({ all: RUNNING.all, own: null });
        runs.countStartedForPublicStats.mockResolvedValue({ all: STARTED.all, own: null });
        agents.countExistingForPublicStats.mockResolvedValue({ all: AGENTS.all, own: null });
    }

    const advance = (ms: number) => jest.advanceTimersByTime(ms);

    beforeEach(() => {
        jest.useFakeTimers({ now: T0, doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
        runs = {
            countRunningForPublicStats: jest.fn().mockResolvedValue(RUNNING),
            countStartedForPublicStats: jest.fn().mockResolvedValue(STARTED),
        };
        agents = { countExistingForPublicStats: jest.fn().mockResolvedValue(AGENTS) };
        warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    describe('the switch', () => {
        it('answers 404 and reads nothing while switched off', async () => {
            const service = build({ enabled: false, ownOrganizationIds: [ORG_A] });

            const error = await service.getStats().catch((caught) => caught);

            expect(error).toBeInstanceOf(NotFoundException);
            expect((error as HttpException).getStatus()).toBe(404);
            expect((error as HttpException).getResponse()).toEqual({
                statusCode: 404,
                error: 'Not Found',
                message: 'Cannot GET /api/public/stats',
            });
            expect(runs.countRunningForPublicStats).not.toHaveBeenCalled();
            expect(runs.countStartedForPublicStats).not.toHaveBeenCalled();
            expect(agents.countExistingForPublicStats).not.toHaveBeenCalled();
        });

        it('answers the counts while switched on', async () => {
            answerWithoutOwn();

            await expect(build().getStats()).resolves.toEqual({
                computedAt: '2026-12-08T10:30:00.000Z',
                all: {
                    agents: 1_234,
                    agentsRunning: 5,
                    runsRunning: 7,
                    runsStarted: 98_765,
                    runsFinished: 98_700,
                },
            });
        });

        it('logs each configuration warning once, at start', () => {
            build({ warnings: ['EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS:malformed_id_ignored'] });

            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain(
                'EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS:malformed_id_ignored',
            );
        });
    });

    describe('own', () => {
        it('is omitted entirely when no Organization is configured', async () => {
            answerWithoutOwn();

            const body = await build().getStats();

            expect(Object.keys(body)).toEqual(['computedAt', 'all']);
            expect('own' in body).toBe(false);
            expect(runs.countRunningForPublicStats).toHaveBeenCalledWith([]);
            expect(runs.countStartedForPublicStats).toHaveBeenCalledWith([]);
            expect(agents.countExistingForPublicStats).toHaveBeenCalledWith([]);
        });

        it('is omitted even if a repository answered own figures nobody asked for', async () => {
            const body = await build().getStats();

            expect('own' in body).toBe(false);
        });

        it('carries the same five counts for the configured Organizations', async () => {
            const body = await build({ ownOrganizationIds: [ORG_A, ORG_B] }).getStats();

            expect(body).toEqual({
                computedAt: '2026-12-08T10:30:00.000Z',
                all: {
                    agents: 1_234,
                    agentsRunning: 5,
                    runsRunning: 7,
                    runsStarted: 98_765,
                    runsFinished: 98_700,
                },
                own: {
                    agents: 12,
                    agentsRunning: 2,
                    runsRunning: 2,
                    runsStarted: 4_321,
                    runsFinished: 4_300,
                },
            });
            expect(runs.countRunningForPublicStats).toHaveBeenCalledWith([ORG_A, ORG_B]);
            expect(runs.countStartedForPublicStats).toHaveBeenCalledWith([ORG_A, ORG_B]);
            expect(agents.countExistingForPublicStats).toHaveBeenCalledWith([ORG_A, ORG_B]);
        });
    });

    describe('counts only', () => {
        it('answers exactly three keys, five non-negative integers each, and nothing a repository adds', async () => {
            // Whatever a repository might one day return next to its counts stays behind.
            runs.countRunningForPublicStats.mockResolvedValue({
                all: { runs: 7, agents: 5, organizationId: ORG_A, agentIds: ['canary-agent-id'] },
                own: { runs: 2, agents: 2, tenantId: 'canary-tenant-id' },
                byOrganization: { [ORG_B]: 2 },
            });
            runs.countStartedForPublicStats.mockResolvedValue({
                all: { started: 98_765, finished: 98_700, name: 'canary-name' },
                own: { started: 4_321, finished: 4_300, summary: 'canary-text' },
            });

            const body = await build({ ownOrganizationIds: [ORG_A, ORG_B] }).getStats();

            expect(Object.keys(body).sort()).toEqual(['all', 'computedAt', 'own']);
            for (const group of [body.all, body.own!]) {
                expect(Object.keys(group).sort()).toEqual([...COUNT_KEYS].sort());
                for (const value of Object.values(group)) {
                    expect(Number.isInteger(value)).toBe(true);
                    expect(value).toBeGreaterThanOrEqual(0);
                }
            }
            const json = JSON.stringify(body);
            for (const secret of [ORG_A, ORG_B, 'canary', 'organizationId', 'tenantId']) {
                expect(json).not.toContain(secret);
            }
            expect(new Date(body.computedAt).toISOString()).toBe(body.computedAt);
        });

        it('turns a count a database answered as text, a fraction or nonsense into a non-negative integer', async () => {
            runs.countRunningForPublicStats.mockResolvedValue({
                all: { runs: '7', agents: 5.9 },
                own: null,
            });
            runs.countStartedForPublicStats.mockResolvedValue({
                all: { started: -3, finished: 'many' },
                own: null,
            });
            agents.countExistingForPublicStats.mockResolvedValue({ all: null, own: null });

            expect((await build().getStats()).all).toEqual({
                agents: 0,
                agentsRunning: 5,
                runsRunning: 7,
                runsStarted: 0,
                runsFinished: 0,
            });
        });
    });

    describe('time to live', () => {
        it('serves the running counts from memory for 2 seconds and the totals for 60', async () => {
            const service = build({ ownOrganizationIds: [ORG_A] });
            const reads = () => ({
                running: runs.countRunningForPublicStats.mock.calls.length,
                started: runs.countStartedForPublicStats.mock.calls.length,
                agents: agents.countExistingForPublicStats.mock.calls.length,
            });

            const first = await service.getStats();
            expect(reads()).toEqual({ running: 1, started: 1, agents: 1 });

            // Inside the 2 seconds: the same answer, no read.
            advance(PUBLIC_STATS_RUNNING_TTL_MS - 1);
            expect(await service.getStats()).toEqual(first);
            expect(reads()).toEqual({ running: 1, started: 1, agents: 1 });

            // At 2 seconds: the running counts are read again, the totals are not.
            runs.countRunningForPublicStats.mockResolvedValue({
                all: { runs: 9, agents: 6 },
                own: { runs: 3, agents: 2 },
            });
            runs.countStartedForPublicStats.mockResolvedValue({
                all: { started: 98_770, finished: 98_701 },
                own: { started: 4_322, finished: 4_300 },
            });
            advance(1);
            const second = await service.getStats();
            expect(reads()).toEqual({ running: 2, started: 1, agents: 1 });
            expect(second.computedAt).toBe('2026-12-08T10:30:02.000Z');
            expect(second.all).toMatchObject({ runsRunning: 9, agentsRunning: 6 });
            expect(second.own).toMatchObject({ runsRunning: 3, agentsRunning: 2 });
            // …while the totals are still the ones read at the start.
            expect(second.all).toMatchObject({ runsStarted: 98_765, runsFinished: 98_700 });

            // Just before a minute: the totals have still been read once.
            advance(PUBLIC_STATS_TOTALS_TTL_MS - PUBLIC_STATS_RUNNING_TTL_MS - 1);
            await service.getStats();
            expect(reads()).toEqual({ running: 3, started: 1, agents: 1 });

            // At a minute: read again, and the new totals are served…
            advance(1);
            const third = await service.getStats();
            expect(reads()).toEqual({ running: 3, started: 2, agents: 2 });
            expect(third.all).toMatchObject({ runsStarted: 98_770, runsFinished: 98_701 });
            expect(third.own).toMatchObject({ runsStarted: 4_322 });
            // …while computedAt stays the instant of the RUNNING counts, read a millisecond earlier.
            expect(third.computedAt).toBe('2026-12-08T10:30:59.999Z');
        });

        it('reads at most once per window however many requests arrive', async () => {
            const service = build();

            for (let second = 0; second < 10; second += 1) {
                for (let request = 0; request < 20; request += 1) await service.getStats();
                advance(1_000);
            }

            // Ten seconds, 200 requests: five reads of the running counts, one of the totals.
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(5);
            expect(runs.countStartedForPublicStats).toHaveBeenCalledTimes(1);
            expect(agents.countExistingForPublicStats).toHaveBeenCalledTimes(1);
        });
    });

    describe('concurrent requests', () => {
        it('share one read when nothing is cached yet', async () => {
            const running = deferred<typeof RUNNING>();
            const started = deferred<typeof STARTED>();
            runs.countRunningForPublicStats.mockReturnValue(running.promise);
            runs.countStartedForPublicStats.mockReturnValue(started.promise);
            const service = build({ ownOrganizationIds: [ORG_A] });

            const requests = Array.from({ length: 50 }, () => service.getStats());
            await Promise.resolve();
            running.resolve(RUNNING);
            started.resolve(STARTED);
            const bodies = await Promise.all(requests);

            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(1);
            expect(runs.countStartedForPublicStats).toHaveBeenCalledTimes(1);
            expect(agents.countExistingForPublicStats).toHaveBeenCalledTimes(1);
            for (const body of bodies) expect(body).toEqual(bodies[0]);
            expect(bodies[0].all.runsRunning).toBe(7);
        });

        it('share one read when the cached counts have expired', async () => {
            const service = build();
            await service.getStats();
            advance(PUBLIC_STATS_TOTALS_TTL_MS);

            const running = deferred<typeof RUNNING>();
            const started = deferred<typeof STARTED>();
            const existing = deferred<typeof AGENTS>();
            runs.countRunningForPublicStats.mockReturnValue(running.promise);
            runs.countStartedForPublicStats.mockReturnValue(started.promise);
            agents.countExistingForPublicStats.mockReturnValue(existing.promise);

            const requests = Array.from({ length: 50 }, () => service.getStats());
            await Promise.resolve();
            running.resolve({ all: { runs: 8, agents: 6 }, own: null });
            started.resolve({ all: { started: 98_800, finished: 98_792 }, own: null });
            existing.resolve({ all: 1_240, own: null });
            const bodies = await Promise.all(requests);

            // One read at the start, one for all fifty.
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(2);
            expect(runs.countStartedForPublicStats).toHaveBeenCalledTimes(2);
            expect(agents.countExistingForPublicStats).toHaveBeenCalledTimes(2);
            for (const body of bodies) {
                expect(body.all).toEqual({
                    agents: 1_240,
                    agentsRunning: 6,
                    runsRunning: 8,
                    runsStarted: 98_800,
                    runsFinished: 98_792,
                });
            }
        });

        it('starts a new read for the next request once the shared one has settled', async () => {
            const service = build();
            await Promise.all([service.getStats(), service.getStats()]);
            advance(PUBLIC_STATS_RUNNING_TTL_MS);
            await Promise.all([service.getStats(), service.getStats()]);

            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(2);
        });
    });

    describe('a database error', () => {
        const failure = new Error('connection terminated: db.internal.example:5432');

        it('serves the last good running counts, with the computedAt they were read at', async () => {
            const service = build({ ownOrganizationIds: [ORG_A] });
            const good = await service.getStats();

            advance(PUBLIC_STATS_RUNNING_TTL_MS);
            runs.countRunningForPublicStats.mockRejectedValue(failure);
            const stale = await service.getStats();

            expect(stale).toEqual(good);
            expect(stale.computedAt).toBe('2026-12-08T10:30:00.000Z');
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(2);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain('serving the last good values');
        });

        it('does not ask a failing database again before the retry interval, then recovers', async () => {
            const service = build();
            await service.getStats();

            advance(PUBLIC_STATS_RUNNING_TTL_MS);
            runs.countRunningForPublicStats.mockRejectedValue(failure);
            await service.getStats();
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(2);

            // Thirty requests inside the retry interval: not one more read.
            advance(PUBLIC_STATS_RETRY_MS - 1);
            for (let request = 0; request < 30; request += 1) await service.getStats();
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(2);

            // After it: one read, and the fresh numbers with a fresh computedAt.
            runs.countRunningForPublicStats.mockResolvedValue({
                all: { runs: 11, agents: 9 },
                own: null,
            });
            advance(1);
            const recovered = await service.getStats();
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(3);
            expect(recovered.all).toMatchObject({ runsRunning: 11, agentsRunning: 9 });
            expect(recovered.computedAt).toBe('2026-12-08T10:30:04.000Z');
        });

        it('serves the last good totals while the running counts keep refreshing', async () => {
            const service = build();
            await service.getStats();

            advance(PUBLIC_STATS_TOTALS_TTL_MS);
            runs.countStartedForPublicStats.mockRejectedValue(failure);
            runs.countRunningForPublicStats.mockResolvedValue({
                all: { runs: 3, agents: 3 },
                own: null,
            });
            const body = await service.getStats();

            expect(body.all).toEqual({
                agents: 1_234,
                agentsRunning: 3,
                runsRunning: 3,
                runsStarted: 98_765,
                runsFinished: 98_700,
            });
            expect(body.computedAt).toBe('2026-12-08T10:31:00.000Z');
        });

        it('keeps both totals from the same read when only the Agent count fails', async () => {
            const service = build();
            await service.getStats();

            advance(PUBLIC_STATS_TOTALS_TTL_MS);
            agents.countExistingForPublicStats.mockRejectedValue(failure);
            runs.countStartedForPublicStats.mockResolvedValue({
                all: { started: 99_000, finished: 98_990 },
                own: null,
            });
            const body = await service.getStats();

            // The totals are one snapshot: a half-failed read replaces none of them.
            expect(body.all).toMatchObject({
                agents: 1_234,
                runsStarted: 98_765,
                runsFinished: 98_700,
            });
        });

        it('answers 503 with no detail when nothing was ever read', async () => {
            runs.countRunningForPublicStats.mockRejectedValue(failure);
            const service = build();

            const error = await service.getStats().catch((caught) => caught);

            expect(error).toBeInstanceOf(HttpException);
            expect((error as HttpException).getStatus()).toBe(503);
            expect((error as HttpException).getResponse()).toEqual({
                statusCode: 503,
                error: 'Service Unavailable',
                message: 'Statistics are temporarily unavailable',
            });
            const answered = JSON.stringify((error as HttpException).getResponse());
            expect(answered).not.toContain('db.internal.example');
            expect(answered).not.toContain('at ');
            expect(warn.mock.calls[0][0]).toContain('no earlier values to serve');
        });

        it('answers 503 when the totals were never read, even with running counts in hand', async () => {
            runs.countStartedForPublicStats.mockRejectedValue(failure);
            const service = build();

            const error = await service.getStats().catch((caught) => caught);

            expect((error as HttpException).getStatus()).toBe(503);
        });

        it('keeps answering 503 without a read inside the retry interval, then serves once the database is back', async () => {
            runs.countRunningForPublicStats.mockRejectedValue(failure);
            const service = build();
            await expect(service.getStats()).rejects.toMatchObject({ status: 503 });

            advance(PUBLIC_STATS_RETRY_MS - 1);
            for (let request = 0; request < 30; request += 1) {
                await expect(service.getStats()).rejects.toMatchObject({ status: 503 });
            }
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(1);

            runs.countRunningForPublicStats.mockResolvedValue({ all: RUNNING.all, own: null });
            advance(1);
            await expect(service.getStats()).resolves.toMatchObject({
                all: { runsRunning: 7 },
            });
        });

        it('fails every request that shared the read the same way', async () => {
            const running = deferred<typeof RUNNING>();
            runs.countRunningForPublicStats.mockReturnValue(running.promise);
            const service = build();

            const requests = Array.from({ length: 20 }, () =>
                service.getStats().catch((caught: HttpException) => caught.getStatus()),
            );
            await Promise.resolve();
            running.reject(failure);

            expect(await Promise.all(requests)).toEqual(Array(20).fill(503));
            expect(runs.countRunningForPublicStats).toHaveBeenCalledTimes(1);
        });
    });
});
