import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoRateLimitedError } from '@ever-works/agent/demo';
import type { BackgroundCallState } from '@ever-works/agent/tasks';

vi.mock('@trigger.dev/sdk', () => ({ logger: { warn: vi.fn() } }));

import { TriggerInternalApiError } from '../../services/trigger-internal-api.client';
import { WATCH_INTERVAL_MS, watchBackgroundCall } from '../watch-background-call.utils';

/** A job must end: with the outcome, with the API's own reason, or before its time is up. */

const RUNNING: BackgroundCallState<string> = { status: 'running' };
const DONE: BackgroundCallState<string> = { status: 'done', result: 'embedded' };
const NINE_MINUTES = 9 * 60_000;

describe('watchBackgroundCall', () => {
    const ask = vi.fn<() => Promise<BackgroundCallState<string>>>();

    /** Watches with the clock running, and answers what came of it. */
    async function watch(): Promise<unknown> {
        const settled = watchBackgroundCall(ask, Date.now() + NINE_MINUTES).catch(
            (error: unknown) => error,
        );
        await vi.advanceTimersByTimeAsync(NINE_MINUTES + 2 * WATCH_INTERVAL_MS);
        return settled;
    }

    beforeEach(() => {
        vi.useFakeTimers();
        ask.mockReset();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('asks until the work is done', async () => {
        ask.mockResolvedValueOnce(RUNNING).mockResolvedValueOnce(RUNNING).mockResolvedValue(DONE);

        await expect(watch()).resolves.toBe('embedded');
        expect(ask).toHaveBeenCalledTimes(3);
    });

    it('fails with the reason of the API', async () => {
        ask.mockResolvedValue({ status: 'failed', message: 'the provider answered 503' });

        await expect(watch()).resolves.toEqual(new Error('the provider answered 503'));
        expect(ask).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['a timeout', new Error('Trigger internal API request timed out after 45000ms')],
        ['a gateway error', new TriggerInternalApiError(504, 'Gateway Time-out')],
    ])('goes on after a lost answer: %s', async (_case, lost) => {
        ask.mockRejectedValueOnce(lost).mockResolvedValue(DONE);

        await expect(watch()).resolves.toBe('embedded');
    });

    it.each([
        ['an unknown target', 'Unknown remote target: KnowledgeBaseJobs'],
        ['an unknown method', 'Method not in allow-list for KnowledgeBaseJobs: embedDocument'],
    ])('says at once that the API is older than the worker: %s', async (_case, answer) => {
        ask.mockRejectedValue(new TriggerInternalApiError(400, answer));

        const failure = await watch();

        expect((failure as Error).message).toContain(
            'The API is older than this job worker, deploy the API first',
        );
        expect((failure as Error).message).toContain(answer);
        expect(ask).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['a refused call', new TriggerInternalApiError(400, 'Missing workId')],
        ['a demo limit', new DemoRateLimitedError(1_000)],
    ])('does not ask again after a refusal: %s', async (_case, refusal) => {
        ask.mockRejectedValue(refusal);

        await expect(watch()).resolves.toBe(refusal);
        expect(ask).toHaveBeenCalledTimes(1);
    });

    it('stops in time when the API never finishes', async () => {
        ask.mockResolvedValue(RUNNING);

        const failure = await watch();

        expect((failure as Error).message).toContain('The API is still at work');
    });

    it('stops in time when the API never answers', async () => {
        const lost = new Error('fetch failed');
        ask.mockRejectedValue(lost);

        await expect(watch()).resolves.toBe(lost);
    });

    it('ends one unanswered request after its time at the latest', async () => {
        const REQUEST_TIMEOUT_MS = 45_000;
        const lost = new Error('Trigger internal API request timed out after 45000ms');
        ask.mockImplementation(
            () =>
                new Promise((_resolve, reject) => {
                    setTimeout(() => reject(lost), REQUEST_TIMEOUT_MS);
                }),
        );
        const watchUntil = Date.now() + NINE_MINUTES;
        let endedAt = Number.POSITIVE_INFINITY;
        const failure = watchBackgroundCall(ask, watchUntil).catch((error: unknown) => {
            endedAt = Date.now();
            return error;
        });

        await vi.advanceTimersByTimeAsync(NINE_MINUTES + 3 * REQUEST_TIMEOUT_MS);

        await expect(failure).resolves.toBe(lost);
        expect(endedAt).toBeLessThanOrEqual(watchUntil + REQUEST_TIMEOUT_MS);
    });
});
