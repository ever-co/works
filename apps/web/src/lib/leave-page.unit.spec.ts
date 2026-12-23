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
    const location = {
        href: 'http://localhost:3000/activity',
        pathname: '/activity',
        assign: vi.fn(),
    };
    let answer = () => {};

    // The clock stands still, so that no answer can come from the five seconds running out.
    beforeEach(() => {
        vi.useFakeTimers();
        location.pathname = '/activity';
        location.assign.mockClear();
        vi.stubGlobal('window', { location });
        reachQueueEnd.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        document.body.replaceChildren();
    });

    function clickLink(href: string, click: MouseEventInit = {}, download?: string): void {
        const link = document.createElement('a');
        link.href = href;
        if (download) link.download = download;
        link.innerHTML = '<span>Open</span>';
        link.addEventListener('click', (event) => event.preventDefault());
        document.body.append(link);
        link.firstElementChild?.dispatchEvent(
            new MouseEvent('click', { bubbles: true, cancelable: true, ...click }),
        );
    }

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

    it('gives way to a link clicked during the wait, before the browser shows its address', async () => {
        const opening = openDocument(TASK);
        clickLink('/settings');

        await expect(opening).resolves.toBe(false);
        answer();
        await Promise.resolve();
        expect(location.assign).not.toHaveBeenCalled();
    });

    it('opens the address chosen last when the person comes back to the first one', async () => {
        const OTHER_TASK = '/org/other/tasks/2';
        const first = openDocument(TASK);
        clickLink(OTHER_TASK);
        const second = openDocument(OTHER_TASK);
        await expect(first).resolves.toBe(false);
        clickLink(TASK);
        const third = openDocument(TASK);

        answer();
        await expect(Promise.all([second, third])).resolves.toEqual([false, true]);
        expect(location.assign.mock.calls).toEqual([[TASK]]);
    });

    it('goes on after a download, which a save may start by itself, or a jump on the page', async () => {
        const opening = openDocument(TASK);
        clickLink('blob:http://localhost:3000/1', {}, 'account.json');
        clickLink('/activity#today');

        answer();
        await expect(opening).resolves.toBe(true);
    });

    it('goes on after a second click on the same address, or a click for a new tab', async () => {
        const opening = openDocument(TASK);
        clickLink(TASK);
        clickLink('/settings', { ctrlKey: true });

        answer();
        await expect(opening).resolves.toBe(true);
    });
});
