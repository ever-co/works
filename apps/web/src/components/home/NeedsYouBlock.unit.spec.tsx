import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { HomeBlock, HomeDecisionRow, HomeDecisions } from '@ever-works/contracts';

import messages from '../../../messages/en.json';

const answer = vi.hoisted(() => vi.fn());
const toasts = vi.hoisted(() => ({
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/app/actions/dashboard/home', () => ({ answerHomeDecisionAction: answer }));

import { NeedsYouBlock } from './NeedsYouBlock';
import { HOME_CACHE_TTL_MS } from './home.shared';

const HOUR = 60 * 60 * 1000;

function decision(overrides: Partial<HomeDecisionRow> = {}): HomeDecisionRow {
    return {
        id: 'publish',
        kind: 'approval',
        title: 'Publish the September notes',
        agentName: 'Ops',
        createdAt: '2026-09-14T03:44:00.000Z',
        waitingMs: 2 * HOUR,
        blocking: false,
        options: [
            { id: 'approve', label: 'Approve it' },
            { id: 'reject', label: 'Reject it' },
        ],
        ...overrides,
    };
}

const NO_CHOICES = decision({ id: 'free', title: 'Which tone for the blog?', options: null });

function block(rows: HomeDecisionRow[], total = rows.length): HomeBlock<HomeDecisions> {
    return { status: 'ok', data: { rows, total, overdueCount: 0, blockingCount: 0 } };
}

function ui(value: HomeBlock<HomeDecisions>, onRetry?: () => void) {
    return (
        <NextIntlClientProvider locale="en" messages={messages}>
            <NeedsYouBlock block={value} alsoBroken={[]} onRetry={onRetry} />
        </NextIntlClientProvider>
    );
}

/** `Needs you`: answering a decision with one of its choices, without leaving Home. */
describe('NeedsYouBlock', () => {
    beforeEach(() => {
        answer.mockReset();
        Object.values(toasts).forEach((toast) => toast.mockReset());
    });

    afterEach(() => vi.useRealTimers());

    it('offers the choices as buttons and keeps the link on every row', () => {
        render(ui(block([decision(), NO_CHOICES])));

        const [withChoices, withoutChoices] = screen.getAllByTestId('home-decision-row');
        expect(within(withChoices).getAllByRole('button')).toHaveLength(2);
        expect(within(withChoices).getByRole('link', { name: 'Open' })).toBeInTheDocument();
        expect(within(withoutChoices).queryByRole('button')).toBeNull();
        expect(within(withoutChoices).getByRole('link', { name: 'Open' })).toBeInTheDocument();
    });

    it('shows the whole title next to its choices, and one line of it without', () => {
        render(ui(block([decision(), NO_CHOICES])));

        expect(screen.getByText('Publish the September notes')).not.toHaveClass('truncate');
        expect(screen.getByText('Which tone for the blog?')).toHaveClass('truncate');
    });

    it('says it is answering, then takes the row and its count away', async () => {
        let finish: (value: unknown) => void = () => undefined;
        answer.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        render(ui(block([decision(), NO_CHOICES], 7)));

        fireEvent.click(screen.getByRole('button', { name: 'Approve it' }));

        expect(await screen.findByText('Answering…')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject it' })).toBeNull();
        expect(answer).toHaveBeenCalledWith('publish', 'approve');

        await act(async () => finish({ ok: true, routed: 'approved' }));

        expect(screen.queryByText('Publish the September notes')).toBeNull();
        expect(screen.getByTestId('home-needs-you-open-all')).toHaveTextContent('Open all (6)');
        expect(toasts.success).toHaveBeenCalledWith('Approved.');
    });

    it.each([
        ['steered', undefined, 'success', messages.dashboard.inbox.routed.steered],
        ['resumed', 'resumed', 'success', messages.dashboard.inbox.routed.resumed],
        ['resumed', 'queued', 'success', messages.dashboard.inbox.decisions.resolution.queued],
        ['rejected', 'none', 'success', messages.dashboard.inbox.routed.rejected],
        ['approved', 'failed', 'warning', messages.dashboard.inbox.decisions.resolution.failed],
        [
            'escalation-resolved',
            'none',
            'success',
            messages.dashboard.inbox.routed.escalationResolved,
        ],
        ['already-decided', undefined, 'info', messages.dashboard.inbox.routed.alreadyDecided],
        ['none', 'none', 'success', messages.dashboard.inbox.routed.recorded],
    ] as const)(
        'tells what became of an answer: %s, restart %s',
        async (routed, restart, tone, text) => {
            answer.mockResolvedValue({ ok: true, routed, restart });
            render(ui(block([decision()])));

            fireEvent.click(screen.getByRole('button', { name: 'Approve it' }));

            await waitFor(() => expect(toasts[tone]).toHaveBeenCalledWith(text));
            expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument();
        },
    );

    it('gives the choices back with a message when the answer was not sent', async () => {
        answer.mockResolvedValue({ ok: false });
        render(ui(block([decision()])));

        fireEvent.click(screen.getByRole('button', { name: 'Approve it' }));

        expect(await screen.findByRole('alert')).toHaveTextContent("Your answer wasn't sent.");
        expect(screen.getByRole('button', { name: 'Approve it' })).toBeInTheDocument();
        expect(toasts.success).not.toHaveBeenCalled();
    });

    it('reads Home again when the answered decision is still in the list, and trusts a newer list', async () => {
        vi.useFakeTimers();
        const readAgain = vi.fn();
        answer.mockResolvedValue({ ok: true, routed: 'approved' });
        const { rerender } = render(ui(block([decision(), NO_CHOICES], 7), readAgain));

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Approve it' }));
        });
        expect(readAgain).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(HOME_CACHE_TTL_MS));
        expect(readAgain).toHaveBeenCalledTimes(1);

        rerender(ui(block([NO_CHOICES], 6), readAgain));
        expect(screen.getByTestId('home-needs-you-open-all')).toHaveTextContent('Open all (6)');
        act(() => vi.advanceTimersByTime(HOME_CACHE_TTL_MS * 3));
        expect(readAgain).toHaveBeenCalledTimes(1);
    });

    it('reads Home once more for a second answer given while the first new list was on its way', async () => {
        vi.useFakeTimers();
        const readAgain = vi.fn();
        const second = decision({ id: 'refund', title: 'Refund the order' });
        answer.mockResolvedValue({ ok: true, routed: 'approved' });
        const { rerender } = render(ui(block([decision(), second], 7), readAgain));
        const approveFirstRow = () =>
            act(async () => {
                fireEvent.click(screen.getAllByRole('button', { name: 'Approve it' })[0]);
            });

        await approveFirstRow();
        act(() => vi.advanceTimersByTime(HOME_CACHE_TTL_MS));
        expect(readAgain).toHaveBeenCalledTimes(1);

        await approveFirstRow();
        rerender(ui(block([second, NO_CHOICES], 6), readAgain));
        expect(screen.queryByText('Refund the order')).toBeNull();
        act(() => vi.advanceTimersByTime(HOME_CACHE_TTL_MS));
        expect(readAgain).toHaveBeenCalledTimes(2);
    });
});
