import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { InboxDecision, InboxItem, InboxUndoOutcome } from '@/lib/api/inbox.shared';

/**
 * Taking back an answer from the screen: the button while it is possible, the
 * reason when it is not, and the decision open again with the withdrawn answer
 * still readable.
 */

const actions = vi.hoisted(() => ({ undo: vi.fn(), counts: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('next-intl', () => ({
    useTranslations: (ns: string) => {
        const translate = (key: string, values?: Record<string, unknown>) =>
            values ? `${ns}.${key} ${JSON.stringify(values)}` : `${ns}.${key}`;
        translate.has = () => false;
        return translate;
    },
}));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    useRouter: () => nav,
}));
vi.mock('@/components/ui/show-datetime', () => ({
    ShowDateTime: ({ value }: { value?: string | null }) => <span>{value}</span>,
}));
vi.mock('@/app/actions/dashboard/agent-approvals', () => ({ getApprovalAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/inbox', () => ({
    undoInboxAnswerAction: actions.undo,
    replyToInboxItemAction: vi.fn(),
    getInboxDecisionCountsAction: actions.counts,
    listInboxDecisionsAction: vi.fn(),
    setInboxItemReadAction: vi.fn(async () => undefined),
    setInboxItemArchivedAction: vi.fn(),
    deleteInboxItemAction: vi.fn(),
    previewArchiveAllDecisionsAction: vi.fn(),
    archiveAllDecisionsAction: vi.fn(),
}));

import { InboxAnswerUndo } from './InboxAnswerUndo';
import { InboxClient } from './InboxClient';
import { InboxDecisionsClient } from './InboxDecisionsClient';

const T = 'dashboard.inbox.decisions.undo';
const NOW = new Date('2026-12-28T09:05:00.000Z');
const UNTIL = '2026-12-28T09:10:00.000Z';
const RUN = '3f0c4f5e-6a53-4e0c-9a51-7b1f4f2f9a10';

const OPEN_UNDO = { allowed: true, reason: null, until: UNTIL, runId: null };

function answeredItem(overrides: Partial<InboxItem> = {}): InboxItem {
    return {
        id: 'item-1',
        kind: 'question',
        title: 'Which plan?',
        body: 'Which plan should new shops start on?',
        options: null,
        sourceType: 'agent-run',
        agentId: null,
        agentRunId: 'run-1',
        taskId: null,
        workId: null,
        escalationId: null,
        proposalId: null,
        status: 'answered',
        unread: false,
        answeredAt: '2026-12-28T09:00:00.000Z',
        answerText: 'The free plan',
        answerOptionId: null,
        createdAt: '2026-12-28T08:00:00.000Z',
        updatedAt: '2026-12-28T09:00:00.000Z',
        undo: OPEN_UNDO,
        ...overrides,
    };
}

function answeredDecision(): InboxDecision {
    return {
        ...answeredItem(),
        decision: {
            blocking: false,
            blockingReason: null,
            confidence: null,
            confidenceSource: null,
            reasonCode: null,
            attempted: [],
            actionType: null,
            riskFlags: [],
            agentName: 'Nova',
            taskId: null,
            taskTitle: null,
            taskStatus: null,
            missionId: null,
            runStatus: null,
            dormant: false,
        },
    };
}

/** What the API answers: the same item, open again, with the answer on its record. */
function withdrawn(): { ok: true; outcome: InboxUndoOutcome } {
    const item = answeredItem({
        status: 'open',
        answeredAt: null,
        answerText: null,
        undo: undefined,
        withdrawnAnswers: [
            {
                text: 'The free plan',
                optionId: null,
                answeredAt: '2026-12-28T09:00:00.000Z',
                withdrawnAt: '2026-12-28T09:05:00.000Z',
                withdrawnByUserId: 'user-1',
            },
        ],
    });
    return { ok: true, outcome: { item, runCancelled: true, alreadyOpen: false } };
}

function renderUndo(undo: InboxItem['undo'], agentName: string | null = null) {
    const onUndone = vi.fn();
    const onSendingChange = vi.fn();
    render(
        <InboxAnswerUndo
            item={{ id: 'item-1', undo }}
            agentName={agentName}
            onSendingChange={onSendingChange}
            onUndone={onUndone}
        />,
    );
    return { onUndone, onSendingChange };
}

async function clickUndo() {
    await act(async () => {
        fireEvent.click(screen.getByTestId('inbox-undo-button'));
    });
}

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    for (const mock of [...Object.values(actions), ...Object.values(toasts), nav.refresh]) {
        mock.mockReset();
    }
    actions.counts.mockResolvedValue(null);
});

afterEach(() => vi.useRealTimers());

describe('InboxAnswerUndo', () => {
    it('shows nothing when undo is not a question for the item', () => {
        renderUndo(null);
        expect(screen.queryByTestId('inbox-undo')).toBeNull();
        expect(screen.queryByTestId('inbox-undo-refused')).toBeNull();
    });

    it('takes the answer back and pauses the refresh meanwhile', async () => {
        actions.undo.mockResolvedValue(withdrawn());
        const { onUndone, onSendingChange } = renderUndo(OPEN_UNDO);

        await clickUndo();

        expect(actions.undo).toHaveBeenCalledWith('item-1');
        expect(onSendingChange.mock.calls).toEqual([[true], [false]]);
        expect(onUndone).toHaveBeenCalledWith(expect.objectContaining({ runCancelled: true }));
    });

    it('gives way to the reason when the ten minutes end on screen', () => {
        renderUndo(OPEN_UNDO);
        expect(screen.getByTestId('inbox-undo-button')).toBeTruthy();

        act(() => {
            vi.advanceTimersByTime(5 * 60_000);
        });

        expect(screen.queryByTestId('inbox-undo-button')).toBeNull();
        expect(screen.getByTestId('inbox-undo-refused').textContent).toContain(`${T}.window`);
    });

    it('says who acted and links to the run', () => {
        renderUndo({ allowed: false, reason: 'acted', until: UNTIL, runId: RUN }, 'Nova');
        const refused = screen.getByTestId('inbox-undo-refused');
        expect(refused.textContent).toContain(`${T}.acted {"agent":"Nova"}`);
        expect(screen.getByTestId('inbox-undo-run').getAttribute('href')).toContain(`run=${RUN}`);
    });

    it('shows the reason of the server when the run began before the click', async () => {
        actions.undo.mockResolvedValue({ ok: false, reason: 'acted', runId: RUN });
        const { onUndone } = renderUndo(OPEN_UNDO);

        await clickUndo();

        expect(onUndone).not.toHaveBeenCalled();
        expect(screen.getByTestId('inbox-undo-refused').textContent).toContain(`${T}.actedUnnamed`);
        expect(screen.queryByTestId('inbox-undo-button')).toBeNull();
    });

    it('keeps the button when the request failed', async () => {
        actions.undo.mockRejectedValue(new Error('network down'));
        renderUndo(OPEN_UNDO);

        await clickUndo();

        expect(screen.getByRole('alert').textContent).toBe(`${T}.failed`);
        expect(screen.getByTestId('inbox-undo-button')).toBeTruthy();
    });
});

describe('after an undo', () => {
    it('My Decisions asks again and keeps the withdrawn answer readable', async () => {
        actions.undo.mockResolvedValue(withdrawn());
        render(
            <InboxDecisionsClient
                decisions={[answeredDecision()]}
                total={1}
                counts={null}
                nextCursor={null}
                filters={{ tab: 'answered' }}
            />,
        );

        await clickUndo();

        expect(screen.queryByTestId('inbox-answer')).toBeNull();
        expect(screen.getByTestId('inbox-withdrawn-answers').textContent).toContain(
            'The free plan',
        );
        expect(screen.getByTestId('decision-archive')).toBeTruthy();
        expect(screen.getByTestId('decisions-live-region').textContent).toBe(`${T}.done`);
        expect(toasts.success).toHaveBeenCalledWith(`${T}.done`);
        expect(nav.refresh).toHaveBeenCalledTimes(1);
    });

    it('the message view asks again too', async () => {
        actions.undo.mockResolvedValue(withdrawn());
        render(<InboxClient items={[answeredItem()]} unreadCount={0} view="active" />);

        await clickUndo();

        expect(screen.queryByTestId('inbox-answer')).toBeNull();
        expect(screen.getByTestId('inbox-withdrawn-answers').textContent).toContain(
            'The free plan',
        );
        expect(nav.refresh).toHaveBeenCalledTimes(1);
    });
});
