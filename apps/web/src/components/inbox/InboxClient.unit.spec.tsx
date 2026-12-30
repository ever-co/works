import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { INBOX_POLL_INTERVAL_MS, type InboxItem } from '@/lib/api/inbox.shared';
import { InboxClient } from './InboxClient';

const { router, serverAnswersAction } = vi.hoisted(() => ({
    router: { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() },
    serverAnswersAction: vi.fn(),
}));

vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction }));
vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useFormatter: () => ({ dateTime: () => '' }),
    useLocale: () => 'en',
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => router,
}));

vi.mock('@/app/actions/dashboard/inbox', () => ({
    deleteInboxItemAction: vi.fn(),
    replyToInboxItemAction: vi.fn(),
    setInboxItemArchivedAction: vi.fn(),
    setInboxItemReadAction: vi.fn(),
}));

const NOTICE: InboxItem = {
    id: 'notice-1',
    kind: 'notice',
    title: 'Studio desk is offline',
    body: 'Studio desk stopped reporting.',
    options: null,
    sourceType: 'system',
    sourceMeta: null,
    agentId: null,
    agentRunId: null,
    taskId: null,
    workId: null,
    escalationId: null,
    proposalId: null,
    status: 'open',
    unread: true,
    answeredAt: null,
    answerText: null,
    answerOptionId: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('InboxClient', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('reloads by itself only while the server answers', async () => {
        vi.useFakeTimers();
        serverAnswersAction.mockResolvedValue(false);
        render(<InboxClient items={[NOTICE]} unreadCount={1} view="active" />);

        await vi.advanceTimersByTimeAsync(INBOX_POLL_INTERVAL_MS);
        expect(serverAnswersAction).toHaveBeenCalledTimes(1);
        expect(router.refresh).not.toHaveBeenCalled();

        serverAnswersAction.mockResolvedValue(true);
        await vi.advanceTimersByTimeAsync(INBOX_POLL_INTERVAL_MS);

        expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the linked message and the reply being written when it cannot be read again', () => {
        const linkedItem: InboxItem = { ...NOTICE, id: 'question-1', kind: 'question' };
        const shown = { id: linkedItem.id, state: 'shown', item: linkedItem } as const;
        const failed = { id: linkedItem.id, state: 'failed' } as const;
        const page = (linked: typeof shown | typeof failed) => (
            <InboxClient
                items={[{ ...NOTICE }]}
                unreadCount={0}
                view="active"
                selectedId={linkedItem.id}
                linked={linked}
            />
        );
        const view = render(page(shown));
        const reply = 'Take the supplier in Porto';
        fireEvent.change(screen.getByTestId('inbox-reply-textarea'), { target: { value: reply } });

        view.rerender(page(failed));

        expect(screen.getByTestId('inbox-reply-textarea')).toHaveValue(reply);
        expect(screen.queryByTestId('inbox-link-notice')).toBeNull();
    });

    it('keeps a gap between the icon and the text of every entry in the row menu', () => {
        render(<InboxClient items={[NOTICE]} unreadCount={1} view="active" />);
        fireEvent.click(screen.getByTestId('inbox-row-menu'));

        const entries = screen.getAllByRole('menuitem');

        expect(entries).toHaveLength(3);
        for (const entry of entries) {
            expect(entry.querySelector('svg')).not.toBeNull();
            expect(entry.className).toMatch(/\bgap-2\b/);
        }
    });
});
