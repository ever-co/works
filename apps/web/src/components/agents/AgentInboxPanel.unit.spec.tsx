import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EmailMessageListItem } from '@/lib/api/email-addresses';

const { inboxState, streamMock, approveMock, discardMock } = vi.hoisted(() => ({
    inboxState: {
        messages: [] as unknown[],
        isLoading: true,
        error: null as Error | null,
        mutate: vi.fn(async () => undefined),
        filter: 'all',
        total: null as number | null,
        totalOfAll: null as number | null,
        messagesOfAll: [] as unknown[],
        olderFailed: false,
        setFilter: vi.fn(),
        loadOlder: vi.fn(async () => undefined),
        retry: vi.fn(async () => undefined),
    },
    streamMock: vi.fn(),
    approveMock: vi.fn(),
    discardMock: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
    useLocale: () => 'en',
}));
vi.mock('@/lib/hooks/use-agent-inbox', () => ({ useAgentInbox: () => inboxState }));
vi.mock('@/lib/hooks/use-inbox-stream', () => ({ useInboxStream: streamMock }));
vi.mock('@/app/[locale]/(dashboard)/agents/[id]/inbox/actions', () => ({
    approveDraftAction: approveMock,
    discardDraftAction: discardMock,
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { AgentInboxPanel } from './AgentInboxPanel';

function message(overrides: Partial<EmailMessageListItem>): EmailMessageListItem {
    return {
        id: 'm-1',
        direction: 'outbound',
        from: 'nova@x.com',
        toAddresses: ['ada@x.com'],
        subject: 'Quarterly numbers',
        pluginId: 'postmark',
        sentAt: null,
        receivedAt: null,
        deliveryStatus: null,
        createdAt: '2026-09-14T10:00:00.000Z',
        status: 'sent',
        ...overrides,
    };
}

describe('AgentInboxPanel (AW-05)', () => {
    beforeEach(() => {
        inboxState.messages = [];
        inboxState.isLoading = true;
        inboxState.error = null;
        inboxState.filter = 'all';
        inboxState.total = null;
        inboxState.totalOfAll = null;
        inboxState.messagesOfAll = [];
        inboxState.olderFailed = false;
        inboxState.setFilter.mockClear();
        inboxState.loadOlder.mockClear();
        inboxState.retry.mockClear();
        inboxState.mutate.mockClear();
        streamMock.mockClear();
        approveMock.mockReset();
        discardMock.mockReset();
    });

    it('subscribes to the live stream with the inbox store refresh', () => {
        render(<AgentInboxPanel agentId="agent-1" initialMessages={[]} />);
        expect(streamMock).toHaveBeenCalledWith('agent-1', inboxState.mutate);
    });

    it('shows the server-rendered list until the live list arrives, then the live one', () => {
        const { rerender } = render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ id: 'ssr', subject: 'From the server' })]}
            />,
        );
        expect(screen.getByText('From the server')).toBeInTheDocument();

        inboxState.isLoading = false;
        inboxState.messages = [message({ id: 'live', subject: 'Arrived live' })];
        rerender(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ id: 'ssr', subject: 'From the server' })]}
            />,
        );
        expect(screen.getByText('Arrived live')).toBeInTheDocument();
        expect(screen.queryByText('From the server')).not.toBeInTheDocument();
    });

    it('keeps the server-rendered list when the live fetch fails', () => {
        inboxState.isLoading = false;
        inboxState.error = new Error('offline');
        render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ subject: 'Still here' })]}
            />,
        );
        expect(screen.getByText('Still here')).toBeInTheDocument();
    });

    it('counts drafts waiting for approval and offers the decision only on a draft', () => {
        render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[
                    message({ id: 'd-1', status: 'draft' }),
                    message({ id: 'd-2', status: 'draft' }),
                    message({ id: 's-1', status: 'sent' }),
                ]}
            />,
        );
        expect(screen.getByTestId('agent-inbox-waiting-drafts')).toHaveTextContent(
            'drafts.waiting:{"count":2}',
        );
        expect(screen.getByTestId('email-draft-actions-d-1')).toBeInTheDocument();
        expect(screen.queryByTestId('email-draft-actions-s-1')).not.toBeInTheDocument();
        expect(screen.getByTestId('agent-inbox-status-s-1')).toHaveTextContent(
            'drafts.status.sent',
        );
    });

    it('approves a draft and refreshes the list', async () => {
        approveMock.mockResolvedValue({ ok: true });
        render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ id: 'd-1', status: 'draft' })]}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'drafts.approve' }));

        await waitFor(() => expect(approveMock).toHaveBeenCalledWith('agent-1', 'd-1'));
        expect(await screen.findByText('drafts.approved')).toBeInTheDocument();
        expect(inboxState.mutate).toHaveBeenCalled();
    });

    it('explains a send-limit refusal and that the draft is kept', async () => {
        approveMock.mockResolvedValue({
            ok: false,
            error: 'refused',
            refusal: {
                kind: 'sendLimit',
                limitKind: 'inboxDaily',
                used: 100,
                cap: 100,
                retryAfterSeconds: 600,
            },
        });
        render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ id: 'd-1', status: 'draft' })]}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'drafts.approve' }));

        const status = await screen.findByRole('status');
        expect(status.textContent).toContain('drafts.sendLimit:');
        expect(status.textContent).toContain('"minutes":10');
        expect(status.textContent).toContain('drafts.kept');
    });

    it('discards a draft', async () => {
        discardMock.mockResolvedValue({ ok: true });
        render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ id: 'd-1', status: 'draft' })]}
            />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'drafts.discard' }));
        expect(await screen.findByText('drafts.discarded')).toBeInTheDocument();
        expect(discardMock).toHaveBeenCalledWith('agent-1', 'd-1');
    });

    it('counts all the messages and loads older ones while there are any', () => {
        const newest = [message({ id: 'm-1' }), message({ id: 'm-2' })];
        const { rerender } = render(
            <AgentInboxPanel agentId="agent-1" initialMessages={newest} initialTotal={120} />,
        );
        expect(screen.getByText('summary:{"count":120}')).toBeInTheDocument();
        expect(screen.getByText('list.shown:{"shown":2,"total":120}')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'list.older' }));
        expect(inboxState.loadOlder).toHaveBeenCalledTimes(1);

        inboxState.isLoading = false;
        inboxState.messages = newest;
        inboxState.total = 2;
        inboxState.totalOfAll = 2;
        rerender(<AgentInboxPanel agentId="agent-1" initialMessages={newest} initialTotal={120} />);
        expect(screen.queryByRole('button', { name: 'list.older' })).not.toBeInTheDocument();
    });

    it('keeps the messages and the button when older ones could not be loaded', () => {
        inboxState.olderFailed = true;
        render(
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[message({ subject: 'Still here' })]}
                initialTotal={120}
            />,
        );
        expect(screen.getByRole('alert')).toHaveTextContent('list.failed');
        expect(screen.getByText('Still here')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'list.older' })).toBeEnabled();
    });

    it('shows the chosen direction and still announces the drafts of all messages', () => {
        inboxState.isLoading = false;
        inboxState.filter = 'inbound';
        inboxState.total = 0;
        inboxState.totalOfAll = 1;
        inboxState.messagesOfAll = [message({ id: 'd-1', status: 'draft' })];
        render(<AgentInboxPanel agentId="agent-1" initialMessages={[]} />);

        const received = screen.getByRole('button', { name: 'list.received' });
        expect(received).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByText('list.noneReceived')).toBeInTheDocument();
        expect(screen.getByTestId('agent-inbox-waiting-drafts')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'list.sent' }));
        expect(inboxState.setFilter).toHaveBeenCalledWith('outbound');
    });

    it('says that the messages could not be loaded instead of that there are none', () => {
        inboxState.isLoading = false;
        inboxState.error = new Error('offline');
        render(<AgentInboxPanel agentId="agent-1" initialMessages={[]} />);
        expect(screen.queryByText('empty')).not.toBeInTheDocument();
        expect(screen.queryByText('summary:{"count":0}')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'list.retry' }));
        expect(inboxState.retry).toHaveBeenCalledTimes(1);
    });

    it('stays quiet when a refresh fails after the messages of a direction were loaded', () => {
        inboxState.isLoading = false;
        inboxState.filter = 'inbound';
        inboxState.messages = [message({ direction: 'inbound', subject: 'Loaded before' })];
        inboxState.error = new Error('offline');
        render(<AgentInboxPanel agentId="agent-1" initialMessages={[]} />);
        expect(screen.getByText('Loaded before')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
