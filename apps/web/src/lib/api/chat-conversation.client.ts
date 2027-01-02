import { createConversation } from '@/app/actions/dashboard/conversations';
import { browserApiFetch } from './browser-api';
import type { ConversationSummary } from './conversations';

interface NewChatConversation {
    readonly providerId?: string;
    readonly title?: string;
    readonly model?: string;
}

/** Creates the conversation of a new chat without waiting for the Server Actions of the page. */
export async function createChatConversation(
    input: NewChatConversation,
): Promise<Pick<ConversationSummary, 'id'>> {
    const response = await browserApiFetch('/api/chat/conversations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
    });
    // Without a session the Server Action leads to the sign-in page.
    if (response.status === 401) {
        return createConversation(input.providerId, input.title, input.model);
    }
    if (!response.ok) throw new Error(`The conversation was refused with ${response.status}`);
    return response.json();
}
