import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { AgentActionProposal } from '@/lib/api/agent-approvals';
import messages from '../../../messages/en.json';

const actions = vi.hoisted(() => ({
    approveAllProposalsAction: vi.fn(),
    approveHeldActionAction: vi.fn(),
    approveProposalAction: vi.fn(),
    rejectProposalAction: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/app/actions/dashboard/agent-approvals', () => actions);

import { ApprovalsQueue } from './ApprovalsQueue';
import { HeldActionCard } from './HeldActionCard';

function held(overrides: Partial<AgentActionProposal> = {}): AgentActionProposal {
    return {
        id: 'p1',
        userId: 'u1',
        agentId: 'a1',
        runId: 'r1',
        actionType: 'send_message',
        title: 'Send "Offer for March" to ann@example.com',
        payload: {
            kind: 'held-tool-call',
            tool: 'sendEmail',
            args: {
                to: ['ann@example.com'],
                subject: 'Offer for March',
                bodyText: 'Hello Ann, here is the offer.',
                replyTo: 'sales@example.com',
            },
        },
        riskFlags: [],
        subjectKey: null,
        status: 'pending',
        decidedById: null,
        decidedAt: null,
        decidedVia: null,
        executionState: 'pending',
        executedAt: null,
        executionError: null,
        expiresAt: '2026-03-16T09:00:00.000Z',
        staleReason: null,
        tenantId: null,
        organizationId: null,
        createdAt: '2026-03-02T09:00:00.000Z',
        updatedAt: '2026-03-02T09:00:00.000Z',
        ...overrides,
    };
}

function show(children: React.ReactNode) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {children}
        </NextIntlClientProvider>,
    );
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-02T09:00:00.000Z') });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('HeldActionCard', () => {
    it('shows everything that will be sent, and until when it waits', () => {
        show(<HeldActionCard proposal={held()} />);

        expect(screen.getByText('ann@example.com')).toBeTruthy();
        expect(screen.getByTestId('held-action-body').textContent).toBe(
            'Hello Ann, here is the offer.',
        );
        expect(screen.getByText('Also goes with it (1)').closest('details')?.open).toBe(true);
        expect(screen.getByText('sales@example.com')).toBeTruthy();
        expect(screen.getByTestId('held-action-state-p1').textContent).toMatch(
            /^Waits for your yes until Mar 16, 2026/,
        );
    });

    it.each([
        [{ executionState: 'executed', executedAt: '2026-03-02T10:00:00.000Z' }, /^Done, Mar 2/],
        [
            { status: 'pending', remindedAt: '2026-03-02T09:00:00.000Z' },
            /^This has waited for a week\. Without your answer it is dropped on Mar 16, 2026/,
        ],
        [{ status: 'pending', expiresAt: '2026-03-02T08:00:00.000Z' }, /^Nobody answered in time/],
        [
            { executionState: 'failed', executionError: 'toolGone' },
            /^It could not be done: The Agent may not do this any more/,
        ],
        [
            { executionState: 'failed', executionError: 'The daily limit is reached.' },
            /^It could not be done: The daily limit is reached\.$/,
        ],
        [{ executionState: 'discarded', decidedVia: 'guardrail' }, /switched off now/],
        [{ executionState: 'discarded', decidedVia: 'user' }, /^Rejected\./],
    ] as Array<[Partial<AgentActionProposal>, RegExp]>)(
        'says what became of it: %j',
        (overrides, text) => {
            show(<HeldActionCard proposal={held({ status: 'approved', ...overrides })} />);

            expect(screen.getByTestId('held-action-state-p1').textContent).toMatch(text);
        },
    );
});

describe('ApprovalsQueue with a stopped action', () => {
    beforeEach(() => vi.clearAllMocks());

    it('can not be approved after its last day', () => {
        show(
            <ApprovalsQueue initialApprovals={[held({ expiresAt: '2026-03-02T08:00:00.000Z' })]} />,
        );

        expect(screen.getByTestId('approval-approve-p1').hasAttribute('disabled')).toBe(true);
        expect(screen.getByText(/^Nobody answered in time/)).toBeTruthy();
    });

    it('asks to look again when something changed, then sends that change back', async () => {
        actions.approveHeldActionAction
            .mockResolvedValueOnce({ ok: false, staleReason: 'branchMoved:sha-2' })
            .mockResolvedValueOnce({ ok: true });
        const commit = held({
            actionType: 'publish',
            payload: {
                kind: 'held-tool-call',
                tool: 'commitToRepo',
                args: { message: 'New prices', files: [{ path: 'prices.md', body: '10 EUR' }] },
            },
        });
        show(<ApprovalsQueue initialApprovals={[commit]} />);
        const approve = screen.getByTestId('approval-approve-p1');
        expect(approve.textContent).toBe('Approve and publish');
        expect(screen.getByTestId('approval-approve-all').hasAttribute('disabled')).toBe(true);

        fireEvent.click(approve);

        await screen.findByTestId('held-action-changed-p1');
        expect(approve.textContent).toBe('Confirm and publish');

        fireEvent.click(approve);

        await waitFor(() => expect(screen.queryByTestId('approval-row-p1')).toBeNull());
        expect(actions.approveHeldActionAction.mock.calls).toEqual([
            ['p1', null],
            ['p1', 'branchMoved:sha-2'],
        ]);
        expect(actions.approveProposalAction).not.toHaveBeenCalled();
    });

    it('never treats a payload alone as an action the platform kept', () => {
        show(<ApprovalsQueue initialApprovals={[held({ executionState: 'not_required' })]} />);

        expect(screen.queryByTestId('held-action-p1')).toBeNull();
        expect(screen.getByTestId('approval-approve-p1').textContent).toBe('Approve');
    });
});
