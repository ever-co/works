import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { AgentRunExecuteResult } from '@ever-works/agent/agents';
import {
    executeWithinTimeLimit,
    hasUsedUpTimeLimit,
} from '../trigger/worker/utils/run-time-limit.utils';

const RUN_ID = '33333333-3333-4333-8333-333333333333';
const HOUR_MS = 3_600_000;
const FINISHED: AgentRunExecuteResult = { runId: RUN_ID, status: 'dispatched' };

describe('executeWithinTimeLimit', () => {
    let runs: {
        recordTimeLimit: ReturnType<typeof vi.fn>;
        failAtTimeLimit: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        runs = {
            recordTimeLimit: vi.fn().mockResolvedValue(undefined),
            failAtTimeLimit: vi.fn().mockResolvedValue(true),
        };
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function finishesAfter(ms: number): () => Promise<AgentRunExecuteResult> {
        return () => new Promise((resolve) => setTimeout(() => resolve(FINISHED), ms));
    }

    function start(execute: (signal: AbortSignal) => Promise<AgentRunExecuteResult>, usedMs = 0) {
        return executeWithinTimeLimit({
            runs,
            runId: RUN_ID,
            claimedAt: Date.now() - usedMs,
            limitSeconds: 3600,
            execute,
        });
    }

    it('hands back the result of a run that ends in time, and keeps its limit', async () => {
        const execution = start(finishesAfter(HOUR_MS - 1000));
        await vi.advanceTimersByTimeAsync(2 * HOUR_MS);

        await expect(execution).resolves.toEqual({ result: FINISHED, reachedLimit: false });
        expect(runs.recordTimeLimit).toHaveBeenCalledWith(RUN_ID, 3600);
        expect(runs.failAtTimeLimit).not.toHaveBeenCalled();
    });

    it('stops a run at its limit, counted from when it was claimed', async () => {
        const execution = start(finishesAfter(3 * HOUR_MS), HOUR_MS / 2);
        await vi.advanceTimersByTimeAsync(HOUR_MS / 2 - 1000);
        expect(runs.failAtTimeLimit).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1000);

        await expect(execution).resolves.toEqual({
            result: { runId: RUN_ID, status: 'dispatch-failed' },
            reachedLimit: true,
        });
        expect(runs.failAtTimeLimit).toHaveBeenCalledTimes(1);
        expect(runs.failAtTimeLimit).toHaveBeenCalledWith(RUN_ID, 3600);
    });

    it('tells the call that nobody waits for it after the limit', async () => {
        const execute = vi.fn((_signal: AbortSignal) => finishesAfter(3 * HOUR_MS)());
        const execution = start(execute);
        await vi.advanceTimersByTimeAsync(HOUR_MS - 1000);
        const [signal] = execute.mock.calls[0];
        expect(signal.aborted).toBe(false);

        await vi.advanceTimersByTimeAsync(1000);
        await execution;
        expect(signal.aborted).toBe(true);
    });

    describe('for a caller that looks at what the run left', () => {
        const startWithLastStep = (runsForMs: number) =>
            executeWithinTimeLimit({
                runs,
                runId: RUN_ID,
                claimedAt: Date.now(),
                limitSeconds: 3600,
                lastStepMs: 10_000,
                execute: finishesAfter(runsForMs),
            });

        it.each([
            ['the step ends', HOUR_MS + 4000, 4000],
            ['ten seconds have passed', 3 * HOUR_MS, 10_000],
        ])('waits after the limit until %s', async (_case, runsForMs, waitedMs) => {
            const settled = vi.fn();
            const execution = startWithLastStep(runsForMs);
            void execution.then(settled);

            await vi.advanceTimersByTimeAsync(HOUR_MS + waitedMs - 1);
            expect(runs.failAtTimeLimit).toHaveBeenCalledTimes(1);
            expect(settled).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1);
            await expect(execution).resolves.toMatchObject({ reachedLimit: true });
        });
    });

    it.each([
        ['had already ended', () => Promise.resolve(false)],
        ['could not be ended', () => Promise.reject(new Error('unknown method'))],
    ])('waits for the result of a run that %s at its limit', async (_case, answer) => {
        runs.failAtTimeLimit.mockImplementation(answer);
        const execution = start(finishesAfter(HOUR_MS + 5000));
        await vi.advanceTimersByTimeAsync(HOUR_MS + 5000);

        await expect(execution).resolves.toEqual({ result: FINISHED, reachedLimit: false });
    });

    it('runs with a server that cannot keep the limit', async () => {
        runs.recordTimeLimit.mockRejectedValue(new Error('unknown method'));
        const execution = start(finishesAfter(1000));
        await vi.advanceTimersByTimeAsync(1000);

        await expect(execution).resolves.toEqual({ result: FINISHED, reachedLimit: false });
    });

    it('passes on the error of a run that throws', async () => {
        const execution = start(() => Promise.reject(new Error('socket closed')));

        await expect(execution).rejects.toThrow('socket closed');
    });
});

describe('hasUsedUpTimeLimit', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('counts from when the run was claimed', () => {
        const span = { claimedAt: Date.now(), limitSeconds: 3600 };

        vi.advanceTimersByTime(HOUR_MS - 1);
        expect(hasUsedUpTimeLimit(span)).toBe(false);

        vi.advanceTimersByTime(1);
        expect(hasUsedUpTimeLimit(span)).toBe(true);
    });
});
