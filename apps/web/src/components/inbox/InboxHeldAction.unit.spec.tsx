import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { InboxDecision } from '@/lib/api/inbox.shared';
import messages from '../../../messages/en.json';

const mocks = vi.hoisted(() => ({
    getApprovalAction: vi.fn(),
    replyToHeldActionAction: vi.fn(),
    replyToInboxItemAction: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/dashboard/agent-approvals', () => ({
    getApprovalAction: mocks.getApprovalAction,
}));
vi.mock('@/app/actions/dashboard/inbox', () => ({
    replyToHeldActionAction: mocks.replyToHeldActionAction,
    replyToInboxItemAction: mocks.replyToInboxItemAction,
    undoInboxAnswerAction: vi.fn(),
}));

import { InboxDecisionDetail } from './InboxDecisionDetail';

const PROPOSAL = {
    id: 'p1',
    status: 'pending',
    executionState: 'pending',
    expiresAt: '2026-03-16T09:00:00.000Z',
    staleReason: null as string | null,
    payload: {
        kind: 'held-tool-call',
        tool: 'openPullRequest',
        args: { title: 'New prices', body: 'Raises two prices.', head: 'prices' },
    },
};

const DECISION = {
    id: 'i1',
    kind: 'approval',
    status: 'open',
    title: 'Open the pull request "New prices"',
    body: 'An agent proposed this.',
    sourceType: 'proposal',
    proposalId: 'p1',
    options: [
        { id: 'approve', label: 'Approve' },
        { id: 'reject', label: 'Reject' },
    ],
    withdrawnAnswers: [],
    answeredAt: null,
    agentId: null,
    createdAt: '2026-03-02T09:00:00.000Z',
    decision: { attempted: [], riskFlags: [], agentName: null, confidence: null },
} as unknown as InboxDecision;

function show(onReplied = vi.fn()) {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <InboxDecisionDetail
                decision={DECISION}
                position={1}
                total={1}
                outcome={null}
                onPrevious={null}
                onNext={null}
                onSendingChange={vi.fn()}
                onReplied={onReplied}
                onUndone={vi.fn()}
                archiving={false}
                archiveBlocked={false}
                onSetArchived={vi.fn()}
            />
        </NextIntlClientProvider>,
    );
    return onReplied;
}

describe('My Decisions with a stopped action', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-02T09:00:00.000Z') });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('shows its content, and confirms a change only after the person has seen it', async () => {
        mocks.getApprovalAction
            .mockResolvedValueOnce(PROPOSAL)
            .mockResolvedValue({ ...PROPOSAL, staleReason: 'branchMoved:sha-2' });
        mocks.replyToHeldActionAction
            .mockResolvedValueOnce({ ok: false, staleReason: 'branchMoved:sha-2' })
            .mockResolvedValueOnce({ ok: true, outcome: { routed: 'approved', restart: 'none' } });
        const onReplied = show();

        expect((await screen.findByTestId('held-action-body')).textContent).toBe(
            'Raises two prices.',
        );
        fireEvent.click(screen.getByLabelText('Approve and publish'));
        fireEvent.click(screen.getByTestId('inbox-send-reply'));

        await screen.findByTestId('held-action-changed-p1');
        expect(onReplied).not.toHaveBeenCalled();
        expect(screen.getByLabelText('Confirm and publish')).toBeTruthy();

        fireEvent.click(screen.getByTestId('inbox-send-reply'));

        await waitFor(() => expect(onReplied).toHaveBeenCalledTimes(1));
        const [first, second] = mocks.replyToHeldActionAction.mock.calls;
        expect(first[1]).not.toHaveProperty('confirmedChange');
        expect(second[1]).toMatchObject({
            optionId: 'approve',
            confirmedChange: 'branchMoved:sha-2',
        });
    });

    it('offers no answer once the last day is over', async () => {
        mocks.getApprovalAction.mockResolvedValue(PROPOSAL);
        mocks.replyToHeldActionAction.mockRejectedValue(new Error('too late'));
        const onReplied = show();
        fireEvent.click(await screen.findByLabelText('Approve and publish'));

        vi.setSystemTime(new Date('2026-03-16T09:00:00.000Z'));
        fireEvent.click(screen.getByTestId('inbox-send-reply'));

        expect(await screen.findByText(/^Nobody answered in time/)).toBeTruthy();
        expect(screen.queryByTestId('inbox-send-reply')).toBeNull();
        expect(onReplied).not.toHaveBeenCalled();
    });

    it('says when the content could not be read, and reads it again', async () => {
        mocks.getApprovalAction.mockResolvedValueOnce(null).mockResolvedValue(PROPOSAL);
        show();

        const note = await screen.findByTestId('decision-held-unreadable');
        fireEvent.click(note.querySelector('button') as HTMLButtonElement);

        expect(await screen.findByTestId('held-action-body')).toBeTruthy();
        expect(screen.queryByTestId('decision-held-unreadable')).toBeNull();
    });
});
