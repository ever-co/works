import { cleanup, render, screen } from '@testing-library/react';
import type { UIMessage } from '@ai-sdk/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatAttachmentsBlock, type ChatAttachmentRef } from '@/lib/ai/attachments';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/en' }));
vi.mock('./ChatMarkdown', () => ({
    ChatMarkdown: ({ content }: { content: string }) => <div>{content}</div>,
}));
vi.mock('./ChatToolResult', () => ({ ChatToolResult: () => null }));
vi.mock('@/components/works/detail/kb/KbCitationFooter', () => ({ KbCitationFooter: () => null }));

import { ChatMessage } from './ChatMessage';

const SHA = 'a'.repeat(64);
const PLAN: ChatAttachmentRef = {
    name: 'garden-plan.png',
    url: `/api/uploads/u1/${SHA}.png`,
    mimeType: 'image/png',
    kind: 'upload',
};

function show(text: string, role: UIMessage['role'] = 'user') {
    const message: UIMessage = { id: 'm-1', role, parts: [{ type: 'text', text }] };
    return render(<ChatMessage message={message} isStreaming={false} isLastMessage={false} />);
}

afterEach(cleanup);

describe('a message', () => {
    it.each(['user', 'assistant'] as const)('says it is from the %s', (role) => {
        const { container } = show('Plan my garden', role);

        expect(container.querySelector(`[data-message-role="${role}"]`)?.textContent).toBe(
            'Plan my garden',
        );
    });
});

describe('a sent message with a file', () => {
    it('shows the text and the file, without the block for the model', () => {
        const { container } = show(`Plan my garden${formatAttachmentsBlock([PLAN])}`);

        expect(container.textContent).toBe('Plan my gardengarden-plan.png');
        const file = screen.getByRole('link');
        expect(file.getAttribute('href')).toBe(PLAN.url);
    });

    it('shows an older file, stored under the name of the storage, as an attachment', () => {
        const { container } = show(
            `Plan my garden${formatAttachmentsBlock([{ ...PLAN, name: `${SHA}.png` }])}`,
        );

        expect(container.textContent).toBe('Plan my gardenattachmentFallbackName');
        expect(container.querySelector(`[title*="${SHA}"]`)).toBeNull();
    });

    it('shows a file sent alone without an empty bubble', () => {
        const { container } = show(formatAttachmentsBlock([PLAN]));

        expect(container.textContent).toBe('garden-plan.png');
        expect(container.querySelector('p')).toBeNull();
    });

    it('leaves an answer of the model as it is', () => {
        const answer = `The block looks like this:${formatAttachmentsBlock([PLAN])}`;
        const { container } = show(answer, 'assistant');

        expect(container.textContent).toBe(answer);
        expect(screen.queryByRole('link')).toBeNull();
    });
});
