import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { InboxItem } from '@/lib/api/inbox.shared';
import { InboxClient } from './InboxClient';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useFormatter: () => ({ dateTime: () => '' }),
    useLocale: () => 'en',
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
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
