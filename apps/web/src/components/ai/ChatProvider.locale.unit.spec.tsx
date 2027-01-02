import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const send = vi.hoisted(() => vi.fn());
vi.mock('@ai-sdk/react', () => ({
    useChat: () => ({
        messages: [],
        status: 'ready',
        sendMessage: send,
        setMessages: vi.fn(),
        regenerate: vi.fn(),
        stop: vi.fn(),
    }),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/works' }));
vi.mock('@/app/actions/dashboard/generator-form', () => ({
    getGlobalFormSchema: async () => ({ success: true, data: { providers: { ai: [] } } }),
}));
vi.mock('@/app/actions/dashboard/conversations', () => ({
    listConversations: async () => ({ conversations: [] }),
    getConversation: vi.fn(),
    deleteConversation: vi.fn(),
    updateConversationModel: vi.fn(),
}));

vi.mock('@/lib/api/chat-conversation.client', () => ({
    createChatConversation: async () => ({ id: 'conversation-1' }),
}));

import { ChatProvider, useChatContext } from './ChatProvider';

function Ask() {
    const { sendMessage } = useChatContext();
    return <button onClick={() => sendMessage('Show my tasks')}>ask</button>;
}

it('sends the language of the page with a message, so the report cards can use it', async () => {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            <ChatProvider>
                <Ask />
            </ChatProvider>
        </NextIntlClientProvider>,
    );
    await act(async () => {});
    fireEvent.click(screen.getByText('ask'));
    await act(async () => {});

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].body).toMatchObject({ locale: 'de', currentPageUrl: '/works' });
});
