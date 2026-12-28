import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type {
    FeedAwaySummaryResponseDto,
    FeedEntryDto,
    FeedPageDto,
    FeedSeenDto,
} from '@ever-works/contracts';

import messages from '../../../messages/en.json';

const actions = vi.hoisted(() => ({
    getFeedPage: vi.fn(),
    getFeedActors: vi.fn(),
    markFeedSeen: vi.fn(),
    getFeedAwaySummary: vi.fn(),
    dismissFeedAwaySummary: vi.fn(),
}));
const toastError = vi.hoisted(() => vi.fn());

vi.mock('@/app/actions/feed', () => actions);
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('view=feed') }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn() }),
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/components/ui/dialog', () => ({
    Dialog: () => null,
    DialogContent: () => null,
}));

import type { FeedUpdateTransport } from '@/lib/hooks/use-feed-updates';
import { LiveFeed } from './LiveFeed';

const MONDAY = Date.UTC(2026, 11, 28, 8, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const IVY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const WINDOW = 'window-of-the-weekend';

const entry = (id: string, hoursAgo: number, extra: Partial<FeedEntryDto> = {}): FeedEntryDto => ({
    id,
    createdAt: new Date(MONDAY - hoursAgo * HOUR).toISOString(),
    kind: 'work',
    status: 'completed',
    actionType: 'agent_run_completed',
    actor: { kind: 'agent', agentId: IVY, label: 'Ivy' },
    narration: { key: 'agentRunCompleted', params: { actor: 'Ivy' } },
    target: { type: 'none' },
    ...extra,
});

const seenOnFriday: FeedSeenDto = {
    unseenCount: 2,
    lastSeenAt: new Date(MONDAY - 63 * HOUR).toISOString(),
    lastSeenEntryId: 'friday',
};

let hour = 0;

const page = (seen: FeedSeenDto = seenOnFriday): FeedPageDto => ({
    items: [entry('monday', 1), entry('sunday', 20), entry('friday', 63), entry('older', 70)],
    nextCursor: null,
    hasMore: false,
    historyFloor: new Date(MONDAY - 90 * 24 * HOUR).toISOString(),
    asOf: new Date(MONDAY + hour * HOUR).toISOString(),
    ...seen,
});

const summary = (extra = {}): FeedAwaySummaryResponseDto => ({
    state: 'ready',
    summary: {
        awayForMs: 63 * HOUR,
        windowStart: new Date(MONDAY - 63 * HOUR).toISOString(),
        windowEnd: new Date(MONDAY).toISOString(),
        truncatedToWindow: false,
        truncatedToScanCap: false,
        total: 140,
        byKind: { work: 135, decision: 2, delivery: 0, problem: 3, system: 0 },
        topActors: [
            { agentId: IVY, label: 'Ivy', status: 'active', count: 90, lastActivityAt: null },
        ],
        otherActorCount: 2,
        decisionsWaiting: 2,
        failures: 3,
        window: WINDOW,
        ...extra,
    },
});

const answer = (data: FeedAwaySummaryResponseDto) => ({ success: true, data });

function renderFeed(transport: FeedUpdateTransport = () => () => undefined) {
    const onUnseenCountChange = vi.fn();
    const onFiltersChange = vi.fn();
    const utils = render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <LiveFeed
                initialPage={page()}
                initialActors={[]}
                onOpenActivityLog={vi.fn()}
                onFiltersChange={onFiltersChange}
                onUnseenCountChange={onUnseenCountChange}
                transport={transport}
            />
        </NextIntlClientProvider>,
    );
    return { ...utils, onUnseenCountChange, onFiltersChange };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function setInFront(isInFront: boolean) {
    vi.spyOn(document, 'hasFocus').mockReturnValue(isInFront);
    const box = { top: 100, bottom: 150, height: 50 } as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box);
}

describe('LiveFeed: where the person stopped and what happened since', () => {
    beforeEach(() => {
        // Two hours after the test before: a visit left there is over by now.
        hour += 2;
        vi.useFakeTimers({ now: MONDAY + hour * HOUR });
        window.localStorage.clear();
        Object.values(actions).forEach((action) => action.mockReset());
        toastError.mockReset();
        actions.getFeedPage.mockResolvedValue({ success: true, data: page() });
        actions.getFeedAwaySummary.mockResolvedValue(answer({ state: 'none' }));
        actions.dismissFeedAwaySummary.mockResolvedValue(undefined);
        actions.markFeedSeen.mockResolvedValue({
            success: true,
            data: { unseenCount: 0, lastSeenAt: page().asOf, lastSeenEntryId: 'monday' },
        });
        setInFront(false);
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('draws the line above the newest entry already seen, and keeps it while the mark moves', async () => {
        const { onUnseenCountChange } = renderFeed();
        await pass(0);

        expect(screen.getByTestId('feed-new-divider')).toHaveTextContent('New · 2');
        expect(screen.getByTestId('feed-stop-line').nextElementSibling).toHaveAttribute(
            'data-entry-id',
            'friday',
        );
        expect(onUnseenCountChange).toHaveBeenLastCalledWith(2);

        // Another window is in front: nothing counts as seen.
        await pass(10_000);
        expect(actions.markFeedSeen).not.toHaveBeenCalled();

        setInFront(true);
        await pass(2_000);
        expect(actions.markFeedSeen).not.toHaveBeenCalled();
        await pass(3_000);
        expect(actions.markFeedSeen).toHaveBeenCalledExactlyOnceWith({ upToActivityId: 'monday' });
        expect(onUnseenCountChange).toHaveBeenLastCalledWith(0);
        expect(screen.getByTestId('feed-new-divider')).toHaveTextContent('New · 2');
    });

    it('clears line, count and card with "Mark all seen", and says so when that failed', async () => {
        actions.getFeedAwaySummary.mockResolvedValue(answer(summary()));
        actions.markFeedSeen.mockResolvedValueOnce({ success: false, error: 'load-failed' });
        const { onUnseenCountChange, unmount } = renderFeed();
        await pass(0);

        fireEvent.click(screen.getByRole('button', { name: 'Mark all seen' }));
        await pass(0);
        expect(toastError).toHaveBeenCalledWith("Couldn't mark the feed as seen. Try again.");
        expect(screen.getByTestId('feed-away-card')).toBeInTheDocument();

        fireEvent.keyDown(window, { key: 'm' });
        await pass(0);
        expect(actions.markFeedSeen).toHaveBeenLastCalledWith({ upToCreatedAt: page().asOf });
        expect(screen.queryByTestId('feed-new-divider')).toBeNull();
        expect(screen.queryByTestId('feed-stop-line')).toBeNull();
        expect(screen.queryByTestId('feed-away-card')).toBeNull();
        expect(onUnseenCountChange).toHaveBeenLastCalledWith(0);

        // Back from another view, with the page as it was when it was first opened.
        unmount();
        const again = renderFeed();
        await pass(0);
        expect(screen.queryByTestId('feed-new-divider')).toBeNull();
        expect(again.onUnseenCountChange).toHaveBeenLastCalledWith(0);
    });

    it('begins a new visit when the tab comes back after half an hour', async () => {
        let notify: () => void = () => undefined;
        const { onUnseenCountChange } = renderFeed((listener) => {
            notify = listener;
            return () => undefined;
        });
        await pass(0);
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        fireEvent(document, new Event('visibilitychange'));
        await pass(31 * MINUTE);

        const lastSeenAt = entry('sunday', 20).createdAt;
        const fresh = page({ unseenCount: 1, lastSeenAt, lastSeenEntryId: 'sunday' });
        actions.getFeedPage.mockResolvedValue({ success: true, data: fresh });
        hidden.mockReturnValue(false);
        fireEvent(document, new Event('visibilitychange'));
        await pass(0);
        await act(async () => notify());
        await pass(0);

        expect(screen.getByTestId('feed-new-divider')).toHaveTextContent('New · 1');
        expect(screen.getByTestId('feed-stop-line').nextElementSibling).toHaveAttribute(
            'data-entry-id',
            'sunday',
        );
        expect(onUnseenCountChange).toHaveBeenLastCalledWith(1);
        expect(actions.getFeedAwaySummary).toHaveBeenCalledTimes(2);
    });

    it('does not call read entries new when an old page comes back after half an hour', async () => {
        const { unmount } = renderFeed();
        await pass(0);
        setInFront(true);
        await pass(5_000);
        expect(actions.markFeedSeen).toHaveBeenCalledOnce();
        unmount();
        setInFront(false);
        await pass(31 * MINUTE);

        // The page the router kept says "2 new, you stopped at Friday": that was read long ago.
        let notify: () => void = () => undefined;
        const { onUnseenCountChange } = renderFeed((listener) => {
            notify = listener;
            return () => undefined;
        });
        await pass(0);
        expect(screen.queryByTestId('feed-new-divider')).toBeNull();
        expect(onUnseenCountChange).not.toHaveBeenCalled();

        const now = new Date().toISOString();
        const seenAll = { unseenCount: 1, lastSeenAt: now, lastSeenEntryId: 'monday' };
        const items = [entry('tuesday', -hour), ...page().items];
        const fresh = { ...page(seenAll), asOf: now, items };
        actions.getFeedPage.mockResolvedValue({ success: true, data: fresh });
        await act(async () => notify());
        await pass(0);
        expect(screen.getByTestId('feed-new-divider')).toHaveTextContent('New · 1');
        expect(screen.getByTestId('feed-stop-line').nextElementSibling).toHaveAttribute(
            'data-entry-id',
            'monday',
        );
        expect(onUnseenCountChange).toHaveBeenLastCalledWith(1);
    });

    it('shows how long the person was away, and each number filters to exactly its entries', async () => {
        actions.getFeedAwaySummary.mockResolvedValue(answer(summary()));
        window.localStorage.setItem('activity-feed-filters', '{"kinds":["system"]}');
        const { onFiltersChange } = renderFeed();
        await pass(0);

        const card = within(screen.getByTestId('feed-away-card'));
        expect(card.getByText('You were away for 2 days, 15 hours.')).toBeInTheDocument();
        const labels = card.getAllByTestId('feed-away-filter').map((button) => button.textContent);
        expect(labels).toEqual([
            '140 entries',
            '135 work updates',
            '2 decisions',
            '3 problems',
            'Ivy · 90',
        ]);
        expect(card.getByText('and 2 more agents')).toBeInTheDocument();

        fireEvent.click(card.getByRole('button', { name: '3 problems' }));
        await pass(0);
        expect(actions.getFeedPage).toHaveBeenLastCalledWith(
            expect.objectContaining({ window: WINDOW, kinds: ['problem'], cursor: null }),
        );
        expect(onFiltersChange).toHaveBeenLastCalledWith(`kinds=problem&away=${WINDOW}`);
        // The usual filters are kept for the next visit.
        expect(window.localStorage.getItem('activity-feed-filters')).toContain('system');

        // Selected again, it gives the usual filters back instead of deleting them.
        fireEvent.click(card.getByRole('button', { name: '3 problems' }));
        await pass(0);
        expect(onFiltersChange).toHaveBeenLastCalledWith('kinds=system');
        expect(window.localStorage.getItem('activity-feed-filters')).toContain('system');

        fireEvent.click(card.getByRole('button', { name: 'Ivy · 90' }));
        await pass(0);
        expect(actions.getFeedPage).toHaveBeenLastCalledWith(
            expect.objectContaining({ window: WINDOW, agentIds: [IVY], kinds: [] }),
        );

        fireEvent.click(screen.getByTestId('feed-window-chip'));
        await pass(0);
        expect(onFiltersChange).toHaveBeenLastCalledWith(`agents=${IVY}`);
    });

    it('stays closed once closed, also after leaving the feed and coming back', async () => {
        actions.getFeedAwaySummary.mockResolvedValue(answer(summary()));
        const { unmount } = renderFeed();
        await pass(0);

        fireEvent.click(screen.getByRole('button', { name: 'Close this summary' }));
        expect(screen.queryByTestId('feed-away-card')).toBeNull();
        expect(actions.dismissFeedAwaySummary).toHaveBeenCalledOnce();

        unmount();
        renderFeed();
        await pass(0);
        expect(screen.queryByTestId('feed-away-card')).toBeNull();
        expect(actions.getFeedAwaySummary).toHaveBeenCalledOnce();
        expect(screen.getByTestId('feed-new-divider')).toHaveTextContent('New · 2');
    });

    it('says when the summary could not be made, and leaves the feed as it is', async () => {
        actions.getFeedAwaySummary
            .mockResolvedValueOnce(answer({ state: 'failed', awayForMs: 63 * HOUR }))
            .mockResolvedValueOnce({ success: false, error: 'load-failed' })
            .mockResolvedValueOnce(answer(summary({ truncatedToWindow: true })));
        renderFeed();
        await pass(0);

        const card = screen.getByTestId('feed-away-card');
        expect(card).toHaveTextContent("We couldn't count what happened while you were away.");
        expect(screen.getAllByTestId('feed-entry')).toHaveLength(4);
        // A moved mark would leave nothing to count when it is tried again.
        setInFront(true);
        await pass(10_000);
        expect(actions.markFeedSeen).not.toHaveBeenCalled();

        const tryAgain = () => within(card).getByRole('button', { name: 'Try again' });
        fireEvent.click(tryAgain());
        await pass(0);
        fireEvent.click(tryAgain());
        await pass(0);
        expect(screen.getByTestId('feed-away-card')).toHaveTextContent('140 entries');
        expect(screen.getByText('Only the last 7 days are counted.')).toBeInTheDocument();
    });

    it('says so as well when the server did not answer at all', async () => {
        actions.getFeedAwaySummary.mockResolvedValueOnce({ success: false, error: 'load-failed' });
        renderFeed();
        await pass(0);

        const card = screen.getByTestId('feed-away-card');
        expect(card).toHaveTextContent("We couldn't count what happened while you were away.");
        fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
        await pass(0);
        expect(screen.queryByTestId('feed-away-card')).toBeNull();
    });
});
