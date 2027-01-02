import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

type Sent = { id: string; parts: { text: string }[] };

/** The chat library, reduced to what the provider uses: it keeps the messages it is given. */
const chat = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    let messages: Sent[] = [];
    const set = (next: Sent[]) => {
        messages = next;
        listeners.forEach((listener) => listener());
    };
    return {
        read: () => messages,
        set,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        send: vi.fn(async (message: Sent, _options: { body: { conversationId: string } }) =>
            set([...messages, message]),
        ),
        stop: vi.fn(async () => {}),
    };
});
vi.mock('@ai-sdk/react', () => ({
    useChat: () => ({
        messages: useSyncExternalStore(chat.subscribe, chat.read, chat.read),
        status: 'ready',
        sendMessage: chat.send,
        setMessages: chat.set,
        regenerate: vi.fn(),
        stop: chat.stop,
    }),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/fleet' }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('./ChatDictation', () => ({ ChatDictation: () => null }));
vi.mock('@/app/actions/dashboard/generator-form', () => ({
    getGlobalFormSchema: async () => ({ success: true, data: { providers: { ai: [] } } }),
}));

vi.mock('@/app/actions/dashboard/conversations', () => ({
    listConversations: async () => ({ conversations: [] }),
    getConversation: vi.fn(),
    deleteConversation: vi.fn(),
    updateConversationModel: vi.fn(),
}));
const createConversation = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/chat-conversation.client', () => ({
    createChatConversation: createConversation,
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { error: toastError } }));

import { formatAttachmentsBlock } from '@/lib/ai/attachments';
import { ChatInput } from './ChatInput';
import { ChatProvider, useChatContext } from './ChatProvider';

/** As the start page and the create pages send it: the file is in the text. */
const PROMPT_WITH_FILE = `Plan my garden${formatAttachmentsBlock([
    { name: 'garden-plan.png', url: '/api/uploads/u1/plan.png', kind: 'upload' },
])}`;

function Chat() {
    const { messages, status, sendMessage, stop, unsent, takeUnsent, resetChat } = useChatContext();
    const text = messages.map((message) =>
        message.parts.map((part) => 'text' in part && part.text),
    );
    return (
        <>
            <output data-testid="thread">{text.join(' | ')}</output>
            <button onClick={() => sendMessage('A suggestion')}>suggestion</button>
            <button onClick={() => sendMessage(PROMPT_WITH_FILE)}>prompt with a file</button>
            <button onClick={resetChat}>new chat</button>
            <ChatInput
                isStreaming={status === 'submitted'}
                onSubmit={sendMessage}
                onStop={stop}
                unsent={unsent}
                onUnsentTaken={takeUnsent}
            />
        </>
    );
}

/** The new conversation, held back until the test lets it answer. */
function slowConversation() {
    let answer = { resolve: () => {}, reject: () => {} };
    createConversation.mockImplementation(
        () =>
            new Promise((resolve, reject) => {
                answer = {
                    resolve: () => resolve({ id: 'conversation-1' }),
                    reject: () => reject(new Error('offline')),
                };
            }),
    );
    return {
        opens: () => act(async () => answer.resolve()),
        fails: () => act(async () => answer.reject()),
    };
}

const field = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const thread = () => screen.getByTestId('thread').textContent;

async function type(text: string) {
    fireEvent.change(field(), { target: { value: text } });
    await act(async () => {
        fireEvent.submit(field().form!);
    });
}

describe('the first message of a chat, while its conversation is still being created', () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        localStorage.clear();
        chat.set([]);
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
                <ChatProvider>
                    <Chat />
                </ChatProvider>
            </NextIntlClientProvider>,
        );
        await act(async () => {});
    });

    it('shows in the chat at once and goes out when the conversation is there', async () => {
        const conversation = slowConversation();
        await type('How is my fleet?');
        expect(thread()).toBe('How is my fleet?');
        expect(field()).toBeDisabled();
        expect(chat.send).not.toHaveBeenCalled();

        await conversation.opens();
        expect(chat.send).toHaveBeenCalledTimes(1);
        expect(chat.send.mock.calls[0][1].body.conversationId).toBe('conversation-1');
        expect(thread()).toBe('How is my fleet?');
        expect(field()).toBeEnabled();
        expect(field().value).toBe('');
    });

    it('comes back into the field when the conversation cannot be created', async () => {
        const conversation = slowConversation();
        await type('How is my fleet?');
        await conversation.fails();
        expect(toastError).toHaveBeenCalledTimes(1);
        expect(chat.send).not.toHaveBeenCalled();
        expect(thread()).toBe('');
        expect(field().value).toBe('How is my fleet?');
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    });

    it('gives text and file of a prompt from another page back apart', async () => {
        const conversation = slowConversation();
        await act(async () => fireEvent.click(screen.getByText('prompt with a file')));
        expect(createConversation.mock.calls[0][0].title).toBe('Plan my garden');

        await conversation.fails();
        expect(field().value).toBe('Plan my garden');
        expect(screen.getByText('garden-plan.png')).toBeInTheDocument();
    });

    it('comes back when the person stops it, and the next one uses the same conversation', async () => {
        const conversation = slowConversation();
        await type('How is my flet?');
        fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }));
        expect(field().value).toBe('How is my flet?');

        await type('How is my fleet?');
        await conversation.opens();
        expect(createConversation).toHaveBeenCalledTimes(1);
        expect(thread()).toBe('How is my fleet?');
        expect(chat.send).toHaveBeenCalledTimes(1);
        expect(toastError).not.toHaveBeenCalled();
    });

    it('comes back when the person starts a new chat', async () => {
        slowConversation();
        await type('How is my fleet?');
        fireEvent.click(screen.getByText('new chat'));
        expect(thread()).toBe('');
        expect(field().value).toBe('How is my fleet?');
    });

    it('shares its conversation with a second message, in the order they were sent', async () => {
        const conversation = slowConversation();
        await type('How is my fleet?');
        fireEvent.click(screen.getByText('suggestion'));
        expect(thread()).toBe('How is my fleet? | A suggestion');

        await conversation.opens();
        expect(createConversation).toHaveBeenCalledTimes(1);
        const sent = chat.send.mock.calls.map(([message, { body }]) => [
            message.parts[0].text,
            body.conversationId,
        ]);
        expect(sent).toEqual([
            ['How is my fleet?', 'conversation-1'],
            ['A suggestion', 'conversation-1'],
        ]);
        expect(thread()).toBe('How is my fleet? | A suggestion');
    });

    describe('and a second one behind it', () => {
        /** Both messages wait, the conversation opens, and the answer to the first one takes its time. */
        async function firstAnswerRuns() {
            const conversation = slowConversation();
            let answered = () => {};
            chat.send.mockImplementationOnce(async (message) => {
                chat.set([...chat.read(), message]);
                await new Promise<void>((resolve) => (answered = resolve));
            });
            await type('How is my fleet?');
            fireEvent.click(screen.getByText('suggestion'));
            await conversation.opens();
            return { answered: () => act(async () => answered()) };
        }
        const sent = () => chat.send.mock.calls.map(([message]) => message.parts[0].text);

        it('waits for the answer to the first one', async () => {
            const first = await firstAnswerRuns();
            expect(sent()).toEqual(['How is my fleet?']);
            expect(thread()).toBe('How is my fleet? | A suggestion');

            await first.answered();
            expect(sent()).toEqual(['How is my fleet?', 'A suggestion']);
            expect(thread()).toBe('How is my fleet? | A suggestion');
        });

        it('comes back when the person stops the first answer', async () => {
            const first = await firstAnswerRuns();
            fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }));
            await first.answered();
            expect(sent()).toEqual(['How is my fleet?']);
            expect(field().value).toBe('A suggestion');
        });

        it('keeps its place when a third one is sent during the first answer', async () => {
            const first = await firstAnswerRuns();
            fireEvent.click(screen.getByText('suggestion'));
            await first.answered();
            expect(sent()).toEqual(['How is my fleet?', 'A suggestion', 'A suggestion']);
        });

        it('does not hold up a new chat', async () => {
            await firstAnswerRuns();
            fireEvent.click(screen.getByText('new chat'));
            createConversation.mockResolvedValue({ id: 'conversation-2' });
            await type('Something else');
            expect(sent()).toEqual(['How is my fleet?', 'Something else']);
            expect(chat.send.mock.calls[1][1].body.conversationId).toBe('conversation-2');
        });
    });
});
