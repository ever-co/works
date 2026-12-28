import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublishedBoardDto, PublishedTaskCardDto } from '@ever-works/contracts/api';
import messages from '../../../messages/en.json';
import { PublishedView } from './PublishedView';

// The buttons of the page belong to the app, which can also draw a button as a link.
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

const READ_AT = '2026-09-14T12:00:00.000Z';

function card(overrides: Partial<PublishedTaskCardDto> = {}): PublishedTaskCardDto {
    return {
        title: 'Support backlog triage',
        column: 'in_flight',
        priority: 'p1',
        labels: ['support'],
        lastProgressAt: '2026-09-14T11:54:00.000Z',
        stale: false,
        agent: { name: 'Nova' },
        ...overrides,
    };
}

function board(overrides: Partial<PublishedBoardDto> = {}): PublishedBoardDto {
    return {
        workspaceName: 'Northwind Studio',
        sections: { board: true, knowledge: false },
        columns: [
            { key: 'backlog', cards: [], moreCount: 0 },
            { key: 'in_flight', cards: [card()], moreCount: 4 },
            {
                key: 'needs_you',
                cards: [card({ title: 'Supplier shortlist', column: 'needs_you', stale: true })],
                moreCount: 0,
            },
            { key: 'done', cards: [], moreCount: 0 },
        ],
        agents: [{ name: 'Nova', status: 'working', inFlightCount: 1 }],
        recent: [
            {
                actorKind: 'agent',
                actorName: 'Nova',
                narration: { key: 'taskTransitioned', params: { actor: 'Nova', to: 'needs_you' } },
                at: '2026-09-14T09:00:00.000Z',
            },
            {
                actorKind: 'person',
                actorName: null,
                narration: { key: 'taskCompleted', params: { actor: '' } },
                at: '2026-09-14T08:00:00.000Z',
            },
        ],
        generatedAt: READ_AT,
        ...overrides,
    };
}

function openPage(first: PublishedBoardDto | null, problem: 'throttled' | null = null) {
    const onError = vi.fn();
    render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages} onError={onError}>
            <PublishedView
                token="tok-123"
                viewSession="session-1"
                board={first}
                problem={problem}
            />
        </NextIntlClientProvider>,
    );
    return { onError };
}

describe('the page behind a share link', () => {
    const fetchMock = vi.fn<typeof fetch>();

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(READ_AT);
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        fetchMock.mockReset();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('shows the board to read, and nothing to open or change', () => {
        const { onError } = openPage(board());

        const inFlight = screen.getByRole('region', { name: 'In flight' });
        expect(within(inFlight).getByText('Support backlog triage')).toBeInTheDocument();
        expect(within(inFlight).getByText('High')).toBeInTheDocument();
        expect(within(inFlight).getByText('6 minutes ago')).toBeInTheDocument();
        expect(within(inFlight).getByText('+4 more')).toBeInTheDocument();
        expect(screen.getByText('In flight, 5 Tasks')).toBeInTheDocument();

        const needsYou = screen.getByRole('region', { name: 'Needs you' });
        expect(within(needsYou).getByText('Waiting on a person')).toBeInTheDocument();
        expect(within(needsYou).getByText('No recent progress')).toBeInTheDocument();

        const recently = screen.getByRole('region', { name: 'Recently' });
        expect(recently).toHaveTextContent('Nova moved a task to Needs you');
        expect(recently).toHaveTextContent('Someone completed a task');

        expect(screen.queryByRole('link')).toBeNull();
        expect(onError).not.toHaveBeenCalled();
    });

    it('says when the board holds nothing', () => {
        const empty = board({
            columns: board().columns.map((column) => ({ ...column, cards: [], moreCount: 0 })),
        });
        openPage(empty);

        expect(screen.getByText('Nothing on the board yet.')).toBeInTheDocument();
    });

    it('waits with an outline of the board when the first read was refused', async () => {
        openPage(null, 'throttled');

        expect(screen.getByTestId('published-board-skeleton')).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('Too many requests.');

        fetchMock.mockResolvedValueOnce(Response.json(board()));
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
        });
        expect(screen.getByRole('heading', { name: 'Northwind Studio' })).toBeInTheDocument();
    });

    it('takes everything off the page once the link is withdrawn', async () => {
        fetchMock.mockResolvedValue(Response.json({}, { status: 404 }));
        openPage(board());

        await act(async () => {
            await vi.advanceTimersByTimeAsync(20_000);
        });

        expect(
            screen.getByRole('heading', { name: 'This link is no longer active' }),
        ).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent('Northwind Studio');
    });

    it('offers to resume after half an hour without a sign of life', async () => {
        fetchMock.mockImplementation(async () => Response.json(board()));
        openPage(board());

        await act(async () => {
            await vi.advanceTimersByTimeAsync(31 * 60_000);
        });
        const readsSoFar = fetchMock.mock.calls.length;

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        });
        expect(fetchMock).toHaveBeenCalledTimes(readsSoFar + 1);
        expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    });

    it('keeps trying again after a refresh of a page that stopped without a board', async () => {
        fetchMock.mockImplementation(async () => Response.json({}, { status: 503 }));
        openPage(null, 'throttled');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(31 * 60_000);
        });

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
        });
        const readsSoFar = fetchMock.mock.calls.length;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(20_000);
        });

        expect(fetchMock).toHaveBeenCalledTimes(readsSoFar + 1);
    });
});
