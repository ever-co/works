import { beforeEach, describe, expect, it, vi } from 'vitest';

const createConversation = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/dashboard/conversations', () => ({ createConversation }));

import { createChatConversation } from './chat-conversation.client';

const NEW_CHAT = { providerId: 'openrouter', title: 'How is my fleet?' };
const send = vi.fn();

describe('createChatConversation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('fetch', send);
        window.history.replaceState(null, '', '/org/garden/fleet');
    });

    it('asks the address of the chat, in the workspace of the tab', async () => {
        send.mockResolvedValue(Response.json({ id: 'conversation-1' }, { status: 201 }));
        await expect(createChatConversation(NEW_CHAT)).resolves.toEqual({ id: 'conversation-1' });

        const [url, init] = send.mock.calls[0];
        expect(url).toBe('/api/chat/conversations');
        expect(init.headers.get('x-ever-workspace')).toBe('org:garden');
        expect(JSON.parse(init.body)).toEqual(NEW_CHAT);
        expect(createConversation).not.toHaveBeenCalled();
    });

    it('fails when the conversation is refused, so the message comes back', async () => {
        send.mockResolvedValue(Response.json({ code: 'some_limit' }, { status: 429 }));
        await expect(createChatConversation(NEW_CHAT)).rejects.toThrow('429');
        expect(createConversation).not.toHaveBeenCalled();
    });

    it('leaves the way to the sign-in page to the Server Action', async () => {
        send.mockResolvedValue(Response.json({ error: 'Unauthorized' }, { status: 401 }));
        await createChatConversation({ ...NEW_CHAT, model: 'gpt-5' });
        expect(createConversation).toHaveBeenCalledWith('openrouter', 'How is my fleet?', 'gpt-5');
    });
});
