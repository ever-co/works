import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitForStartedWork } from './started-work-search';

const WORK = { id: 'w-1', slug: 'ai-robots-x1', name: 'AI robots' };

describe('waitForStartedWork', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('waits for a Work that is still being made, also while the API does not answer', async () => {
        const find = vi
            .fn()
            .mockResolvedValueOnce(null)
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockResolvedValue(WORK);

        const found = waitForStartedWork('ai-robots-x1', find);
        await vi.advanceTimersByTimeAsync(6_000);

        await expect(found).resolves.toEqual(WORK);
        expect(find).toHaveBeenCalledTimes(3);
        expect(find).toHaveBeenCalledWith('ai-robots-x1');
    });

    it('gives up after a minute', async () => {
        const found = waitForStartedWork('ai-robots-x1', vi.fn().mockResolvedValue(null));
        await vi.advanceTimersByTimeAsync(60_000);

        await expect(found).resolves.toBeNull();
    });
});
