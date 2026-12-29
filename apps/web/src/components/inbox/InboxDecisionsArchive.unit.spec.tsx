import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InboxDecision, InboxDecisionFilters } from '@/lib/api/inbox.shared';

/**
 * My Decisions — putting decisions aside: one from the list or the detail,
 * all of the filtered queue behind a confirmation that names the count, and
 * back again from Archived.
 */

const actions = vi.hoisted(() => ({
    counts: vi.fn(),
    setArchived: vi.fn(),
    preview: vi.fn(),
    archiveAll: vi.fn(),
}));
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
    replyToInboxItemAction: vi.fn(),
    getInboxDecisionCountsAction: actions.counts,
    listInboxDecisionsAction: vi.fn(),
    setInboxItemReadAction: vi.fn(async () => undefined),
    setInboxItemArchivedAction: actions.setArchived,
    previewArchiveAllDecisionsAction: actions.preview,
    archiveAllDecisionsAction: actions.archiveAll,
}));

import { InboxDecisionsClient } from './InboxDecisionsClient';

const T = 'dashboard.inbox.decisions';

function decision(id: string, overrides: Partial<InboxDecision> = {}): InboxDecision {
    return {
        id,
        kind: 'question',
        title: `Decision ${id}`,
        body: `What happened in ${id}`,
        options: null,
        sourceType: 'agent-run',
        agentId: null,
        agentRunId: 'run-1',
        taskId: null,
        workId: null,
        escalationId: null,
        proposalId: null,
        status: 'open',
        unread: false,
        answeredAt: null,
        answerText: null,
        answerOptionId: null,
        createdAt: '2026-09-03T10:00:00.000Z',
        updatedAt: '2026-09-03T10:00:00.000Z',
        ...overrides,
        decision: {
            blocking: false,
            blockingReason: null,
            confidence: null,
            confidenceSource: null,
            reasonCode: null,
            attempted: [],
            actionType: null,
            riskFlags: [],
            agentName: null,
            taskId: null,
            taskTitle: null,
            taskStatus: null,
            missionId: null,
            runStatus: null,
            dormant: false,
        },
    };
}

function queue(
    decisions: InboxDecision[],
    filters: InboxDecisionFilters = { tab: 'open' },
    total = decisions.length,
    nextCursor: string | null = null,
) {
    return (
        <InboxDecisionsClient
            decisions={decisions}
            total={total}
            counts={null}
            nextCursor={nextCursor}
            filters={filters}
        />
    );
}

const renderQueue = (...parts: Parameters<typeof queue>) => render(queue(...parts));

const positionOnScreen = () => screen.getByTestId('decision-position').textContent;

const titlesOnScreen = () =>
    screen.queryAllByTestId('decision-row').map((row) => row.textContent?.slice(0, 10));

async function click(element: HTMLElement) {
    await act(async () => {
        fireEvent.click(element);
    });
}

beforeEach(() => {
    for (const mock of [...Object.values(actions), ...Object.values(toasts), nav.refresh]) {
        mock.mockReset();
    }
    actions.counts.mockResolvedValue(null);
    actions.setArchived.mockResolvedValue({});
});

describe('InboxDecisionsClient — one decision', () => {
    it('archives from the list, shows the next one and says so', async () => {
        renderQueue([decision('a'), decision('b'), decision('c')]);
        await click(screen.getAllByTestId('decision-row')[1]);

        await click(screen.getAllByTestId('decision-row-archive')[1]);

        expect(actions.setArchived).toHaveBeenCalledWith('b', true);
        expect(titlesOnScreen()).toEqual(['Decision a', 'Decision c']);
        expect(screen.getByTestId('decision-detail').textContent).toContain('What happened in c');
        expect(document.activeElement).toBe(screen.getAllByTestId('decision-row')[1]);
        expect(toasts.success).toHaveBeenCalledWith(`${T}.archive.archived`);
        expect(screen.getByTestId('decisions-live-region').textContent).toBe(
            `${T}.archive.archived`,
        );
        expect(actions.counts).toHaveBeenCalledTimes(1);
        expect(nav.refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the decision when it could not be archived', async () => {
        actions.setArchived.mockRejectedValue(new Error('network down'));
        renderQueue([decision('a')]);

        await click(screen.getByTestId('decision-archive'));

        expect(titlesOnScreen()).toEqual(['Decision a']);
        expect(toasts.error).toHaveBeenCalledWith(`${T}.archive.archiveFailed`);
        expect(toasts.success).not.toHaveBeenCalled();
    });

    it('restores from Archived, and says when the work was gone', async () => {
        const gone = decision('a', { status: 'archived', archivedReason: 'source-gone' });
        renderQueue([gone, decision('b', { status: 'archived' })], { tab: 'archived' });

        expect(screen.queryByTestId('decisions-archive-all')).toBeNull();
        expect(screen.queryByTestId('decision-row-archive')).toBeNull();
        expect(screen.getAllByTestId('decision-row-archived-reason')).toHaveLength(1);
        expect(screen.getByTestId('decision-archived-reason').textContent).toBe(
            `${T}.archive.sourceGone`,
        );

        await click(screen.getByTestId('decision-restore'));

        expect(actions.setArchived).toHaveBeenCalledWith('a', false);
        expect(titlesOnScreen()).toEqual(['Decision b']);
        expect(toasts.success).toHaveBeenCalledWith(`${T}.archive.restored`);
    });

    it('counts the decisions that are left at once', async () => {
        renderQueue([decision('a'), decision('b')], { tab: 'open' }, 40);

        await click(screen.getAllByTestId('decision-row-archive')[0]);

        expect(positionOnScreen()).toContain('{"index":1,"total":39}');
    });

    it('does not count a decision twice when the list was read again first', async () => {
        const [a, b, c] = [decision('a'), decision('b'), decision('c')];
        const { rerender, answerFromServer } = await archiveLastSlowly([a, b, c]);
        rerender(queue([a, b]));

        await answerFromServer();

        expect(positionOnScreen()).toContain('"total":2}');
    });

    /** Archives the last of the decisions; `answerFromServer` lets the server answer. */
    async function archiveLastSlowly(decisions = [decision('a'), decision('b'), decision('c')]) {
        let finish: (item: unknown) => void = () => undefined;
        actions.setArchived.mockReturnValue(
            new Promise((resolve) => {
                finish = resolve;
            }),
        );
        const { rerender } = renderQueue(decisions);
        await click(screen.getAllByTestId('decision-row-archive')[decisions.length - 1]);
        return { rerender, answerFromServer: () => act(async () => finish({})) };
    }

    it('offers no second archive while one is on its way', async () => {
        const { answerFromServer } = await archiveLastSlowly();
        const buttons = [
            screen.getAllByTestId('decision-row-archive')[0],
            screen.getByTestId('decision-archive'),
        ] as HTMLButtonElement[];

        expect(buttons.map((button) => button.disabled)).toEqual([true, true]);

        await answerFromServer();

        expect(buttons.map((button) => button.disabled)).toEqual([false, false]);
    });

    it('leaves the cursor in the answer somebody went on to write', async () => {
        const { answerFromServer } = await archiveLastSlowly();
        const answer = screen.getByTestId('inbox-reply-textarea') as HTMLTextAreaElement;
        answer.focus();
        fireEvent.change(answer, { target: { value: 'Keep both' } });

        await answerFromServer();

        expect(titlesOnScreen()).toEqual(['Decision a', 'Decision b']);
        expect(document.activeElement).toBe(answer);
        expect(answer.value).toBe('Keep both');
    });

    it('does not call an answered decision unanswered', async () => {
        const answeredAt = '2026-09-04T10:00:00.000Z';
        actions.setArchived.mockResolvedValue({ status: 'archived', answeredAt });
        renderQueue([decision('a')]);

        await click(screen.getByTestId('decision-archive'));

        expect(toasts.success).toHaveBeenCalledWith(`${T}.archive.allArchived {"count":1}`);
    });

    it('shows the answer of a decision that was archived after it was answered', () => {
        const answered = decision('a', {
            status: 'archived',
            answeredAt: '2026-09-04T10:00:00.000Z',
            answerText: 'Keep both',
        });
        renderQueue([answered], { tab: 'archived' });

        expect(screen.getByTestId('inbox-answer').textContent).toContain('Keep both');
        const note = screen.getByTestId('decision-archived-note');
        expect(note.textContent).not.toContain('detail.archivedNote');
        expect(screen.getByTestId('decision-restore')).toBeTruthy();
    });
});

describe('InboxDecisionsClient — Archive all', () => {
    async function openDialog() {
        await click(screen.getByTestId('decisions-archive-all'));
    }

    it('names the exact count, then archives exactly the decisions it counted', async () => {
        actions.preview.mockResolvedValue({ total: 412, ids: ['a', 'b', 'c'] });
        actions.archiveAll.mockResolvedValue({ archived: 2, skipped: 1 });
        const filters: InboxDecisionFilters = { tab: 'open', kind: 'question' };
        renderQueue([decision('a')], filters, 412);

        await openDialog();

        expect(actions.preview).toHaveBeenCalledWith(filters);
        const dialog = await screen.findByRole('dialog');
        expect(dialog.textContent).toContain('archive.allTitleCapped {"count":3,"total":412}');
        expect(screen.getByTestId('archive-all-capped')).toBeTruthy();
        expect(screen.getByTestId('archive-all-filtered')).toBeTruthy();

        await click(screen.getByTestId('confirm-archive-all'));

        expect(actions.archiveAll).toHaveBeenCalledWith(['a', 'b', 'c']);
        expect(toasts.success).toHaveBeenCalledWith(
            `${T}.archive.allArchived {"count":2} ${T}.archive.allSkipped {"count":1}`,
        );
        expect(nav.refresh).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(screen.queryByTestId('confirm-archive-all')).toBeNull());
    });

    it('keeps no archived decision below the ones that are left', async () => {
        actions.preview.mockResolvedValue({ total: 4, ids: ['b'] });
        actions.archiveAll.mockResolvedValue({ archived: 1, skipped: 0 });
        const view = renderQueue([decision('a'), decision('b')], { tab: 'open' }, 4, 'after-b');

        await openDialog();
        await click(await screen.findByTestId('confirm-archive-all'));
        view.rerender(queue([decision('a')], { tab: 'open' }, 3, 'after-a'));

        expect(screen.getAllByTestId('decision-row')).toHaveLength(1);
    });

    it('never offers to archive a number it could not read', async () => {
        actions.preview.mockRejectedValueOnce(new Error('network down'));
        actions.preview.mockResolvedValueOnce({ total: 1, ids: ['a'] });
        renderQueue([decision('a')]);

        await openDialog();

        const failure = await screen.findByTestId('archive-all-count-failed');
        expect(screen.queryByTestId('confirm-archive-all')).toBeNull();

        await click(failure.querySelector('button') as HTMLButtonElement);

        expect(await screen.findByTestId('confirm-archive-all')).toBeTruthy();
        expect(screen.queryByTestId('archive-all-capped')).toBeNull();
        expect(screen.queryByTestId('archive-all-filtered')).toBeNull();
    });

    it('is not offered on an empty queue', () => {
        renderQueue([]);

        expect(screen.queryByTestId('decisions-archive-all')).toBeNull();
    });
});
