import type { ConversationMessageView } from '@ever-works/contracts';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

import { outboxRowToUiMessage } from './AgentConversation';
import { conversationRowText } from './ConversationListPanel';

const STORAGE_NAME = `${'a'.repeat(64)}.png`;

function shownText(content: string, attachments: ConversationMessageView['attachments']) {
    const message: ConversationMessageView = {
        id: 'm-1',
        conversationId: 'c-1',
        role: 'user',
        content,
        authorType: 'user',
        authorId: 'u-1',
        mentions: null,
        attachments,
        status: 'sent',
        failureCode: null,
        clientMessageId: null,
        replyToMessageId: null,
        createdAt: '2026-12-01T09:00:00.000Z',
    };
    const [part] = outboxRowToUiMessage({ source: 'server', message, retrying: false }).parts;
    return part.type === 'text' && part.text;
}

/** Its text is its name, until December 2026 the name of the storage. */
describe('a file sent alone to an Agent', () => {
    const attachments = [{ uploadId: 'a'.repeat(64), filename: 'garden-plan.png' }];

    it.each([STORAGE_NAME, 'garden-plan.png'])(
        'leaves the text "%s" empty, the file itself stands below it',
        (content) => {
            expect(shownText(content, attachments)).toBe('');
        },
    );

    it('keeps what somebody wrote with it', () => {
        expect(shownText('Is garden-plan.png fine?', attachments)).toBe('Is garden-plan.png fine?');
    });

    it('keeps the same letters when somebody wrote them', () => {
        expect(shownText(STORAGE_NAME, null)).toBe(STORAGE_NAME);
    });

    it('is an attachment in the list of conversations', () => {
        const row = (preview: string) =>
            conversationRowText({ title: null, preview }, 'Attachment');
        expect(row(STORAGE_NAME).preview).toBe('Attachment');
        expect(row('Plan my garden').preview).toBe('Plan my garden');
    });
});
