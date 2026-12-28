import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode, useState, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangelogEntryDto, ChangelogListResponseDto } from '@ever-works/contracts/api';
import messages from '../../../../../messages/en.json';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));

// The app's router follows `history.replaceState`; this stands in for it.
const address = vi.hoisted(() => ({ listeners: new Set<() => void>() }));
vi.mock('next/navigation', () => ({
    useSearchParams: () => {
        const search = useSyncExternalStore(
            (listener) => {
                address.listeners.add(listener);
                return () => address.listeners.delete(listener);
            },
            () => window.location.search,
        );
        return new URLSearchParams(search);
    },
}));

const actions = vi.hoisted(() => ({
    getChangelog: vi.fn(),
    markChangelogRead: vi.fn(),
    markAllChangelogRead: vi.fn(),
}));
vi.mock('@/app/actions/changelog', () => actions);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { WhatsNewUnreadContext } from '@/components/whats-new/whats-new-unread-context';
import { HIGHLIGHT_MS, WhatsNewClient } from './whats-new-client';

const RELEASES = 'https://example.com/releases';

function entry(slug: string, overrides: Partial<ChangelogEntryDto> = {}): ChangelogEntryDto {
    return {
        slug,
        title: `Title of ${slug}`,
        body: 'What changed.',
        category: 'connections',
        kind: 'new',
        publishedAt: '2026-09-05T09:00:00.000Z',
        pinned: false,
        cta: null,
        isRead: false,
        ...overrides,
    };
}

function page(
    entries: ChangelogEntryDto[],
    overrides: Partial<ChangelogListResponseDto> = {},
): ChangelogListResponseDto {
    return {
        entries,
        nextCursor: null,
        total: entries.length,
        unreadCount: 2,
        categoriesWithEntries: ['connections', 'costs'],
        ...overrides,
    };
}

/** The shell's side: it keeps the number on the top-bar button. */
function Shell({ children }: { children: React.ReactNode }) {
    const [unreadCount, setUnreadCount] = useState<number | null>(7);
    return (
        <NextIntlClientProvider locale="en" messages={messages}>
            <output data-testid="badge">{String(unreadCount)}</output>
            <WhatsNewUnreadContext value={{ unreadCount, setUnreadCount }}>
                {children}
            </WhatsNewUnreadContext>
        </NextIntlClientProvider>
    );
}

function open(
    search: string,
    initialPage: ChangelogListResponseDto | null,
    missingEntry: string | null = null,
) {
    window.history.replaceState(null, '', `/whats-new${search}`);
    return render(
        <Shell>
            <WhatsNewClient
                initialPage={initialPage}
                missingEntry={missingEntry}
                releaseNotesUrl={RELEASES}
            />
        </Shell>,
    );
}

const slugsOnScreen = () =>
    screen.getAllByTestId('whats-new-entry').map((card) => card.getAttribute('data-slug'));

describe("the What's new page", () => {
    const replaceState = window.history.replaceState.bind(window.history);
    const writeText = vi.fn();
    const scrollIntoView = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        address.listeners.clear();
        vi.spyOn(window.history, 'replaceState').mockImplementation((data, unused, url) => {
            replaceState(data, unused, url);
            address.listeners.forEach((listener) => listener());
        });
        writeText.mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        Element.prototype.scrollIntoView = scrollIntoView;
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('lists the updates under their months without asking the server again', () => {
        open(
            '',
            page([
                entry('newest'),
                entry('older', { publishedAt: '2026-08-20T09:00:00.000Z', isRead: true }),
            ]),
        );

        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("What's new");
        const months = screen.getAllByRole('heading', { level: 2 });
        expect(months.map((month) => month.textContent)).toEqual(['September 2026', 'August 2026']);
        expect(slugsOnScreen()).toEqual(['newest', 'older']);
        expect(actions.getChangelog).not.toHaveBeenCalled();
        expect(screen.getByTestId('badge')).toHaveTextContent('2');
    });

    it('keeps the list the server read when effects run twice, as in development', () => {
        window.history.replaceState(null, '', '/whats-new');
        render(
            <StrictMode>
                <Shell>
                    <WhatsNewClient
                        initialPage={page([entry('newest')])}
                        missingEntry={null}
                        releaseNotesUrl={RELEASES}
                    />
                </Shell>
            </StrictMode>,
        );

        expect(slugsOnScreen()).toEqual(['newest']);
        expect(actions.getChangelog).not.toHaveBeenCalled();
    });

    it('filters the list and puts the filter into the address', async () => {
        actions.getChangelog.mockResolvedValue({
            success: true,
            data: page([entry('cheaper-runs', { category: 'costs' })]),
        });
        open('', page([entry('newest')]));

        fireEvent.click(screen.getByRole('radio', { name: 'Runs & Costs' }));

        await waitFor(() => expect(slugsOnScreen()).toEqual(['cheaper-runs']));
        expect(window.location.search).toBe('?category=costs');
        expect(actions.getChangelog).toHaveBeenCalledWith({
            category: 'costs',
            cursor: undefined,
        });

        actions.getChangelog.mockResolvedValue({ success: true, data: page([entry('newest')]) });
        fireEvent.click(screen.getByRole('radio', { name: 'All' }));
        await waitFor(() => expect(slugsOnScreen()).toEqual(['newest']));
        expect(window.location.search).toBe('');
    });

    it('opens with the filter a link names', () => {
        open('?category=costs', page([entry('cheaper-runs', { category: 'costs' })]));

        expect(screen.getByRole('radio', { name: 'Runs & Costs' })).toBeChecked();
        expect(actions.getChangelog).not.toHaveBeenCalled();
    });

    it('loads more below what is there', async () => {
        actions.getChangelog.mockResolvedValue({ success: true, data: page([entry('older')]) });
        open('', page([entry('newest')], { nextCursor: 'newest' }));

        fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

        await waitFor(() => expect(slugsOnScreen()).toEqual(['newest', 'older']));
        expect(actions.getChangelog).toHaveBeenCalledWith({
            category: undefined,
            cursor: 'newest',
        });
        expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    });

    it('keeps the list when more cannot be loaded, and tries again', async () => {
        actions.getChangelog.mockResolvedValueOnce({ success: false, error: 'down' });
        actions.getChangelog.mockResolvedValueOnce({ success: true, data: page([entry('older')]) });
        open('', page([entry('newest')], { nextCursor: 'newest' }));

        fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
        expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load updates.");
        expect(slugsOnScreen()).toEqual(['newest']);

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(slugsOnScreen()).toEqual(['newest', 'older']));
    });

    it('says that the list ends at 200 updates and where the older ones are', () => {
        const all = Array.from({ length: 200 }, (_, index) =>
            entry(`update-${index}`, { isRead: true }),
        );
        open('', page(all));

        const end = screen.getByTestId('whats-new-cap');
        expect(end).toHaveTextContent("That's the last 200 updates.");
        expect(within(end).getByRole('link')).toHaveAttribute('href', RELEASES);
    });

    it('scrolls to the update a link names and marks it for two seconds', () => {
        vi.useFakeTimers();
        open('?entry=older', page([entry('newest'), entry('older')]));

        const card = screen.getAllByTestId('whats-new-entry')[1];
        expect(scrollIntoView.mock.instances).toEqual([card]);
        expect(card).toHaveAttribute('data-highlighted', 'true');

        act(() => vi.advanceTimersByTime(HIGHLIGHT_MS));
        expect(card).not.toHaveAttribute('data-highlighted');
    });

    it('says when a link names an update this version does not have, with a way to the list', () => {
        open('?entry=from-tomorrow', page([entry('newest')]), 'from-tomorrow');

        expect(screen.getByText("That update isn't available on this version.")).toBeVisible();
        expect(screen.queryByTestId('whats-new-entry')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'See all updates' }));
        expect(slugsOnScreen()).toEqual(['newest']);
        expect(window.location.search).toBe('');
    });

    it('says when the updates could not be loaded, clears the count and tries again', async () => {
        actions.getChangelog.mockResolvedValue({ success: true, data: page([entry('newest')]) });
        open('', null);

        expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load updates.");
        expect(screen.getByTestId('badge')).toHaveTextContent('null');

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(slugsOnScreen()).toEqual(['newest']));
        expect(screen.getByTestId('badge')).toHaveTextContent('2');
    });

    it('copies a link that opens for anyone, also from inside an Organization', async () => {
        open('', page([entry('newest')]));
        window.history.replaceState(null, '', '/org/acme/whats-new?category=costs');

        fireEvent.click(screen.getAllByRole('button', { name: 'Copy link to this update' })[0]);

        await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Link copied'));
        expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/whats-new?entry=newest`);
    });

    it('says when the browser refuses to copy', async () => {
        writeText.mockRejectedValue(new Error('denied'));
        open('', page([entry('newest')]));

        fireEvent.click(screen.getByRole('button', { name: 'Copy link to this update' }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't copy the link"));
    });

    it('marks everything read and clears the number on the top-bar button', async () => {
        actions.markAllChangelogRead.mockResolvedValue({ success: true, unreadCount: 0 });
        open('', page([entry('newest'), entry('older')]));

        fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));

        await waitFor(() => expect(screen.getByTestId('badge')).toHaveTextContent('0'));
        for (const card of screen.getAllByTestId('whats-new-entry')) {
            expect(card).toHaveAttribute('data-read', 'true');
        }
    });

    it('marks an update read when its button is followed', () => {
        actions.markChangelogRead.mockResolvedValue({ success: true, unreadCount: 1 });
        const cta = { label: 'Open runs', href: '/activity' };
        const { unmount } = open('', page([entry('newest', { cta })]));

        fireEvent.click(screen.getByRole('button', { name: 'Open runs' }));
        expect(router.push).toHaveBeenCalledWith('/activity');
        expect(screen.getByTestId('whats-new-entry')).toHaveAttribute('data-read', 'true');

        unmount();
        expect(actions.markChangelogRead).toHaveBeenCalledWith(['newest']);
    });
});
