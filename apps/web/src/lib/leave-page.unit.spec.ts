import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reachQueueEnd } = vi.hoisted(() => ({ reachQueueEnd: vi.fn<() => Promise<void>>() }));
vi.mock('@/app/actions/queue-end', () => ({ reachQueueEnd }));

import { openDocument, waitForEarlierActions } from './leave-page';

describe('waitForEarlierActions', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('waits until the actions called before are answered', async () => {
        let answer = () => {};
        reachQueueEnd.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
        const done = vi.fn();
        const waiting = waitForEarlierActions().then(done);

        await vi.advanceTimersByTimeAsync(2000);
        expect(done).not.toHaveBeenCalled();

        answer();
        await waiting;
        expect(vi.getTimerCount()).toBe(0);
    });

    it('goes on after five seconds when the server does not answer', async () => {
        reachQueueEnd.mockReturnValue(new Promise<void>(() => {}));
        const done = vi.fn();
        void waitForEarlierActions().then(done);

        await vi.advanceTimersByTimeAsync(4999);
        expect(done).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('goes on when the call fails', async () => {
        reachQueueEnd.mockRejectedValue(new Error('offline'));

        await expect(waitForEarlierActions()).resolves.toBeUndefined();
    });
});

describe('openDocument', () => {
    const TASK = '/org/acme/tasks/1';
    const location = { pathname: '/activity', assign: vi.fn() };
    let answer = () => {};

    beforeEach(() => {
        location.pathname = '/activity';
        location.assign.mockClear();
        vi.stubGlobal('window', { location });
        reachQueueEnd.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('opens the address once the actions called before are answered', async () => {
        const opening = openDocument(TASK);
        await Promise.resolve();
        expect(location.assign).not.toHaveBeenCalled();

        answer();
        await expect(opening).resolves.toBe(true);
        expect(location.assign).toHaveBeenCalledWith(TASK);
    });

    it('leaves a person alone who has opened another page during the wait', async () => {
        const opening = openDocument(TASK);
        location.pathname = '/settings';

        answer();
        await expect(opening).resolves.toBe(false);
        expect(location.assign).not.toHaveBeenCalled();
    });
});
