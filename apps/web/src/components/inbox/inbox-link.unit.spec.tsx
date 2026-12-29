import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { InboxDecision, InboxItem } from '@/lib/api/inbox.shared';

/**
 * A link to one decision or message opens that one, or says why it cannot. Opening another one in
 * its place made people answer a question they had not been asked.
 */

const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const actions = vi.hoisted(() => ({
    replyToInboxItemAction: vi.fn(),
    getInboxDecisionCountsAction: vi.fn(),
    listInboxDecisionsAction: vi.fn(),
    setInboxItemReadAction: vi.fn(),
    setInboxItemArchivedAction: vi.fn(),
    deleteInboxItemAction: vi.fn(),
}));

vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/inbox', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    useRouter: () => nav,
}));

import { InboxClient } from './InboxClient';
import { InboxDecisionsClient } from './InboxDecisionsClient';

function message(id: string, overrides: Partial<InboxItem> = {}): InboxItem {
    return {
        id,
        kind: 'notice',
        title: `Item ${id}`,
        body: `Text of ${id}`,
        status: 'open',
        unread: false,
        answeredAt: null,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        ...overrides,
    } as InboxItem;
}

function decision(id: string): InboxDecision {
    return {
        ...message(id, { kind: 'escalation' }),
        decision: {
            actionType: null,
            blocking: false,
            blockingReason: null,
            confidence: null,
            confidenceSource: null,
            reasonCode: null,
            attempted: [],
            riskFlags: [],
            agentName: 'Researcher',
            taskId: null,
            taskTitle: null,
            taskStatus: null,
            missionId: null,
            runStatus: null,
            dormant: false,
        },
    } as InboxDecision;
}

function inEnglish(page: ReactNode) {
    return (
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            {page}
        </NextIntlClientProvider>
    );
}

type DecisionProps = Partial<Parameters<typeof InboxDecisionsClient>[0]>;

function decisionsPage(ids: string[], props: DecisionProps = {}) {
    return inEnglish(
        <InboxDecisionsClient
            decisions={ids.map(decision)}
            total={ids.length}
            counts={null}
            nextCursor={null}
            filters={{ tab: 'open' }}
            {...props}
        />,
    );
}

function rowTitles(testId: string): string[] {
    const rows = screen.queryAllByTestId(testId);
    return rows.map((row) => within(row).getByText(/^Item /).textContent ?? '');
}

const openRow = () => document.querySelector('[aria-current="true"]');
const detail = () => screen.getByTestId('inbox-detail');

beforeEach(() => {
    vi.resetAllMocks();
    actions.getInboxDecisionCountsAction.mockResolvedValue(null);
    actions.setInboxItemReadAction.mockResolvedValue(undefined);
});

describe('a link to a decision', () => {
    it('says when it was answered and opens no other one', () => {
        const answeredAt = '2026-12-20T09:00:00.000Z';
        const linked = { id: 'old', state: 'answered', answeredAt } as const;
        render(decisionsPage(['a', 'b'], { selectedId: 'old', linked }));

        expect(detail()).toHaveTextContent(/This decision was answered on .*20.*2026/);
        expect(openRow()).toBeNull();
        expect(screen.getByRole('link', { name: 'Show it' })).toHaveAttribute(
            'href',
            '/inbox?view=decisions&tab=answered&id=old',
        );
    });

    it.each([
        ['gone', 'This decision is not here any more.'],
        ['archived', 'This decision was archived. Restore it to answer it.'],
    ] as const)('says so when it is %s', (state, text) => {
        render(decisionsPage(['a'], { selectedId: 'old', linked: { id: 'old', state } }));

        expect(detail()).toHaveTextContent(text);
        expect(openRow()).toBeNull();
    });

    it('offers to try again when it could not be loaded', () => {
        const linked = { id: 'old', state: 'failed' } as const;
        render(decisionsPage(['a'], { selectedId: 'old', linked }));

        expect(detail()).toHaveTextContent('This decision could not be loaded.');
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(nav.refresh).toHaveBeenCalledTimes(1);
    });

    it('opens it on top of the list when the list does not hold it', () => {
        const linked = { id: 'old', state: 'shown', decision: decision('old') } as const;
        render(decisionsPage(['a', 'b'], { selectedId: 'old', linked }));

        expect(rowTitles('decision-row')).toEqual(['Item old', 'Item a', 'Item b']);
        expect(openRow()).toHaveTextContent('Opened from your link');
        expect(detail()).toHaveTextContent('Text of old');
    });

    it('still opens the first decision without a link', () => {
        render(decisionsPage(['a', 'b']));
        expect(openRow()).toHaveTextContent('Item a');
    });
});

describe('the list of decisions when it is read again', () => {
    async function loadTwoPages() {
        actions.listInboxDecisionsAction.mockResolvedValue({
            data: ['c', 'd'].map(decision),
            meta: { total: 4, nextCursor: null },
        });
        const view = render(decisionsPage(['a', 'b'], { total: 4, nextCursor: 'after-b' }));
        fireEvent.click(screen.getByRole('button', { name: /Load 2 more/ }));
        await waitFor(() => expect(rowTitles('decision-row')).toHaveLength(4));
        return view;
    }

    it('keeps the rows loaded below, without the one that left', async () => {
        const view = await loadTwoPages();

        view.rerender(decisionsPage(['b', 'c'], { total: 3, nextCursor: 'after-c' }));

        expect(rowTitles('decision-row')).toEqual(['Item b', 'Item c', 'Item d']);
        expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
    });

    it('loses no row when one from further down moves to the top', async () => {
        const view = await loadTwoPages();

        view.rerender(decisionsPage(['d', 'a'], { total: 4, nextCursor: 'after-a' }));

        expect(rowTitles('decision-row')).toEqual(['Item d', 'Item a', 'Item b', 'Item c']);
    });

    it('starts over when the filters change', async () => {
        const view = await loadTwoPages();
        const filters = { tab: 'open', kind: 'approval' } as const;

        view.rerender(decisionsPage(['b'], { filters, total: 9, nextCursor: 'after-b' }));

        expect(rowTitles('decision-row')).toEqual(['Item b']);
    });
});

type MessageProps = Partial<Parameters<typeof InboxClient>[0]>;

function messagesPage(ids: string[], props: MessageProps = {}) {
    const items = ids.map((id) => message(id));
    return inEnglish(<InboxClient items={items} unreadCount={0} view="active" {...props} />);
}

describe('a link to a message', () => {
    it('opens it on top of the list when the list does not hold it', () => {
        const linked = { id: 'old', state: 'shown', item: message('old') } as const;
        render(messagesPage(['a'], { selectedId: 'old', linked }));

        expect(rowTitles('inbox-row')).toEqual(['Item old', 'Item a']);
        expect(detail()).toHaveTextContent('Text of old');
    });

    it('says that it is gone and opens no other one', () => {
        render(messagesPage(['a'], { selectedId: 'old', linked: { id: 'old', state: 'gone' } }));

        expect(detail()).toHaveTextContent('This message is not here any more.');
        expect(openRow()).toBeNull();
    });

    it('does not come back once the message was archived here', async () => {
        actions.setInboxItemArchivedAction.mockResolvedValue(undefined);
        const view = render(messagesPage(['a', 'b'], { selectedId: 'a' }));
        fireEvent.keyDown(screen.getAllByTestId('inbox-row-menu')[0], { key: 'Enter' });
        fireEvent.click(await screen.findByText('Archive'));
        await waitFor(() => expect(nav.refresh).toHaveBeenCalled());

        const archived = message('a', { status: 'archived' });
        const linked = { id: 'a', state: 'shown', item: archived } as const;
        view.rerender(messagesPage(['b'], { selectedId: 'a', linked }));

        expect(rowTitles('inbox-row')).toEqual(['Item b']);
        expect(openRow()).toHaveTextContent('Item b');
    });
});
