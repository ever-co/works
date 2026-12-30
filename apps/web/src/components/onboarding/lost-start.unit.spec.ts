import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findStartedWorkAction } = vi.hoisted(() => ({ findStartedWorkAction: vi.fn() }));
vi.mock('@/app/actions/onboarding/started-work', () => ({ findStartedWorkAction }));

import { findLostStart } from './lost-start';

const WORK = { id: 'w-1', slug: 'bakeries', name: 'Bakeries' };

describe('the search for a start without an answer', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        findStartedWorkAction.mockReset().mockResolvedValue(null);
    });
    afterEach(() => vi.useRealTimers());

    it('goes on until the Work is there, also over a question that fails', async () => {
        findStartedWorkAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        findStartedWorkAction.mockResolvedValueOnce(null).mockResolvedValueOnce(WORK);

        const found = findLostStart('my-start', 60_000);
        await vi.advanceTimersByTimeAsync(9_000);

        expect(await found).toEqual(WORK);
        expect(findStartedWorkAction).toHaveBeenCalledTimes(3);
        expect(findStartedWorkAction).toHaveBeenCalledWith('my-start');
    });

    it.each([
        ['a connection that broke at once', 200, 12_000],
        ['a gateway that gave up after a minute', 60_000, 120_000],
    ])('ends in time after %s', async (_name, waitedMs, endsAfterMs) => {
        const done = vi.fn();
        void findLostStart('my-start', waitedMs).then(done);

        await vi.advanceTimersByTimeAsync(endsAfterMs - 1);
        expect(done).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toHaveBeenCalledExactlyOnceWith(null);
    });
});
