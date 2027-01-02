import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { EmailMessageListItem } from '@/lib/api/email-addresses';
import { useAgentInbox } from './use-agent-inbox';

/** The mails on the pretended server, newest first. */
let mailbox: EmailMessageListItem[] = [];
let agentNumber = 0;

function mail(minute: number): EmailMessageListItem {
    const createdAt = new Date(Date.UTC(2026, 8, 14, 0, minute)).toISOString();
    const isEven = minute % 2 === 0;
    return {
        id: `mail-${minute}`,
        direction: isEven ? 'inbound' : 'outbound',
        from: 'ada@example.com',
        toAddresses: ['nova@agents.example.com'],
        subject: `Mail ${minute}`,
        pluginId: 'postmark',
        sentAt: null,
        receivedAt: createdAt,
        deliveryStatus: null,
        createdAt,
        status: null,
    } as EmailMessageListItem;
}

function mails(count: number): EmailMessageListItem[] {
    return Array.from({ length: count }, (_, index) => mail(count - index));
}

const fetchMock = vi.fn(async (url: string) => {
    const query = new URL(url, 'http://localhost').searchParams;
    const direction = query.get('direction');
    const offset = Number(query.get('offset'));
    const limit = Number(query.get('limit'));
    const matching = mailbox.filter((m) => !direction || m.direction === direction);
    const body = { messages: matching.slice(offset, offset + limit), total: matching.length };
    return new Response(JSON.stringify(body));
});

function nextAgent(): string {
    agentNumber += 1;
    return `agent-${agentNumber}`;
}

async function openInbox(agentId: string) {
    const view = renderHook(() => useAgentInbox(agentId));
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    return view;
}

function subjects(messages: EmailMessageListItem[]): string[] {
    return messages.map((m) => m.subject);
}

describe('useAgentInbox', () => {
    beforeEach(() => {
        fetchMock.mockClear();
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('shows a mail that arrives live at the top and keeps the older pages', async () => {
        mailbox = mails(120);
        const { result } = await openInbox(nextAgent());
        expect(result.current.messages).toHaveLength(50);
        expect(result.current.total).toBe(120);

        await act(() => result.current.loadOlder());
        expect(result.current.messages).toHaveLength(100);

        mailbox = [mail(121), ...mailbox];
        await act(() => result.current.mutate());
        expect(result.current.messages[0].subject).toBe('Mail 121');
        expect(result.current.messages).toHaveLength(101);

        await act(() => result.current.loadOlder());
        expect(subjects(result.current.messages)).toEqual(subjects(mailbox));
        expect(result.current.total).toBe(121);
    });

    it('repeats no mail when one arrived between two pages', async () => {
        mailbox = mails(80);
        const { result } = await openInbox(nextAgent());
        mailbox = [mail(81), ...mailbox];
        await act(() => result.current.loadOlder());
        const ids = result.current.messages.map((m) => m.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.at(-1)).toBe('mail-1');
    });

    it('takes a mail away that is gone from the server', async () => {
        mailbox = mails(120);
        const { result } = await openInbox(nextAgent());
        await act(() => result.current.loadOlder());
        mailbox = mailbox.filter((m) => m.id !== 'mail-60');
        await act(() => result.current.mutate());
        expect(result.current.messages.map((m) => m.id)).not.toContain('mail-60');
    });

    it('lists one direction, and has the filter and the pages again after a visit elsewhere', async () => {
        mailbox = mails(120);
        const agentId = nextAgent();
        const { result, unmount } = await openInbox(agentId);
        act(() => result.current.setFilter('inbound'));
        await waitFor(() => expect(result.current.total).toBe(60));
        await act(() => result.current.loadOlder());
        const areAllReceived = result.current.messages.every((m) => m.direction === 'inbound');
        expect(areAllReceived).toBe(true);
        expect(result.current.totalOfAll).toBe(120);
        unmount();

        const back = renderHook(() => useAgentInbox(agentId));
        expect(back.result.current.filter).toBe('inbound');
        expect(back.result.current.messages).toHaveLength(60);
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    });

    it('keeps the loaded mails when older ones fail to load, and loads them on the next try', async () => {
        mailbox = mails(70);
        const { result } = await openInbox(nextAgent());
        fetchMock.mockRejectedValueOnce(new Error('offline'));
        await act(() => result.current.loadOlder());
        expect(result.current.olderFailed).toBe(true);
        expect(result.current.messages).toHaveLength(50);

        await act(() => result.current.loadOlder());
        expect(result.current.olderFailed).toBe(false);
        expect(result.current.messages).toHaveLength(70);
    });

    it('says that it loads again while a list that failed is read once more', async () => {
        mailbox = mails(3);
        fetchMock.mockRejectedValueOnce(new Error('offline'));
        const { result } = await openInbox(nextAgent());
        expect(result.current.error).not.toBeNull();

        let retried: Promise<void> = Promise.resolve();
        act(() => {
            retried = result.current.retry();
        });
        expect(result.current.isLoading).toBe(true);
        expect(result.current.error).toBeNull();

        await act(() => retried);
        expect(result.current.isLoading).toBe(false);
        expect(result.current.messages).toHaveLength(3);
    });
});
