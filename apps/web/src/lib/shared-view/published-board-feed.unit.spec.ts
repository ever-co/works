import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARED_VIEW_LIMITS, type PublishedBoardDto } from '@ever-works/contracts/api';
import {
    createPublishedBoardFeed,
    firstBoardState,
    IDLE_STOP_MS,
    REFRESH_MS,
    THROTTLED_REFRESH_MS,
} from './published-board-feed';
import type { SharedViewAnswer } from './shared-view-answer';

const OPENED_AT = new Date('2026-09-14T12:00:00.000Z');

function boardAt(generatedAt: Date): PublishedBoardDto {
    return {
        workspaceName: 'Northwind Studio',
        sections: { board: true, knowledge: false },
        columns: [],
        agents: [],
        recent: [],
        generatedAt: generatedAt.toISOString(),
    };
}

function openPage() {
    const read = vi.fn(async (): Promise<SharedViewAnswer<PublishedBoardDto>> => ({
        kind: 'ok',
        value: boardAt(new Date()),
    }));
    const feed = createPublishedBoardFeed(read, firstBoardState(boardAt(OPENED_AT), null));
    const close = feed.start();
    return { read, feed, close };
}

function setHidden(isHidden: boolean) {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(isHidden);
    document.dispatchEvent(new Event('visibilitychange'));
}

describe('the refreshes of a published board', () => {
    let page: ReturnType<typeof openPage>;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(OPENED_AT);
        page = openPage();
    });

    afterEach(() => {
        page.close();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('keeps the pace the API publishes for its limits', () => {
        expect(REFRESH_MS).toBe(SHARED_VIEW_LIMITS.pollIntervalSeconds * 1000);
        expect(THROTTLED_REFRESH_MS).toBe(SHARED_VIEW_LIMITS.retryAfterSeconds * 1000);
    });

    it('reads the board again every 20 seconds', async () => {
        await vi.advanceTimersByTimeAsync(2 * REFRESH_MS);
        expect(page.read).toHaveBeenCalledTimes(2);
        expect(page.feed.getState().board?.generatedAt).toBe('2026-09-14T12:00:40.000Z');
    });

    it('reads nothing in a hidden tab and catches up when it is shown', async () => {
        setHidden(true);
        await vi.advanceTimersByTimeAsync(10 * REFRESH_MS);
        expect(page.read).not.toHaveBeenCalled();

        setHidden(false);
        await vi.advanceTimersByTimeAsync(0);
        expect(page.read).toHaveBeenCalledTimes(1);
    });

    it('stops after half an hour without a sign of life, until it is resumed', async () => {
        await vi.advanceTimersByTimeAsync(IDLE_STOP_MS);
        expect(page.feed.getState().phase).toBe('paused');
        const readsBeforeTheStop = page.read.mock.calls.length;

        await vi.advanceTimersByTimeAsync(10 * REFRESH_MS);
        expect(page.read).toHaveBeenCalledTimes(readsBeforeTheStop);

        await page.feed.resume();
        expect(page.feed.getState().phase).toBe('live');
        expect(page.read).toHaveBeenCalledTimes(readsBeforeTheStop + 1);
    });

    it('waits a minute after a refusal and keeps the board it has', async () => {
        page.read.mockResolvedValueOnce({ kind: 'throttled' });
        await vi.advanceTimersByTimeAsync(REFRESH_MS);
        expect(page.feed.getState()).toMatchObject({
            problem: 'throttled',
            board: { workspaceName: 'Northwind Studio' },
        });

        await vi.advanceTimersByTimeAsync(THROTTLED_REFRESH_MS - 1);
        expect(page.read).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(page.read).toHaveBeenCalledTimes(2);
        expect(page.feed.getState().problem).toBeNull();
    });

    it('takes the board off the page once the link is withdrawn, for good', async () => {
        page.read.mockResolvedValueOnce({ kind: 'notActive' });
        await vi.advanceTimersByTimeAsync(REFRESH_MS);
        expect(page.feed.getState()).toMatchObject({ phase: 'notActive', board: null });

        await page.feed.resume();
        await vi.advanceTimersByTimeAsync(10 * REFRESH_MS);
        expect(page.read).toHaveBeenCalledTimes(1);
    });
});
