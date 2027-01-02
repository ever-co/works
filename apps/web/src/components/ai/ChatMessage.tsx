'use client';

import { memo } from 'react';
import { cn } from '@/lib/utils/cn';
import type { UIMessage } from '@ai-sdk/react';
import { isToolUIPart } from 'ai';
import { splitAttachmentsBlock, type ChatAttachmentRef } from '@/lib/ai/attachments';
import { ChatMessageContent } from './ChatMessageContent';
import {
    ConversationAttachmentList,
    writtenAttachmentsToConversation,
} from './conversations/ConversationAttachmentList';

interface ChatMessageProps {
    message: UIMessage;
    isStreaming: boolean;
    isLastMessage: boolean;
}

/** A sent message as a person reads it: its text, and the files its text names for the model. */
function readMessage(message: UIMessage): {
    parts: UIMessage['parts'];
    attachments: ChatAttachmentRef[];
} {
    if (message.role !== 'user') return { parts: message.parts, attachments: [] };
    const attachments: ChatAttachmentRef[] = [];
    const parts = message.parts.map((part) => {
        if (part.type !== 'text') return part;
        const written = splitAttachmentsBlock(part.text);
        attachments.push(...written.attachments);
        return { ...part, text: written.text };
    });
    return { parts, attachments };
}

function ChatMessageInner({ message, isStreaming, isLastMessage }: ChatMessageProps) {
    const isUser = message.role === 'user';
    const isMessageStreaming = message.role === 'assistant' && isStreaming && isLastMessage;

    const { parts, attachments } = readMessage(message);
    const hasFiles = attachments.length > 0;

    const hasVisibleContent = parts.some(
        (part) => (part.type === 'text' && part.text?.trim()) || isToolUIPart(part),
    );

    if (!hasVisibleContent && !hasFiles && !isMessageStreaming) {
        return null;
    }

    const hasText = parts.some(
        (p): p is Extract<typeof p, { type: 'text' }> => p.type === 'text' && !!p.text?.trim(),
    );

    const hasBubble = hasVisibleContent || isMessageStreaming;

    return (
        <div
            data-message-role={message.role}
            className={cn('flex flex-col', isUser ? 'items-end' : 'items-start')}
        >
            {hasBubble && (
                <div
                    className={cn(
                        'max-w-[90%] rounded-lg px-3 py-2 wrap-break-word overflow-hidden',
                        isUser
                            ? 'bg-primary/10 dark:bg-white/9 text-text dark:text-text-dark'
                            : 'bg-surface-secondary dark:bg-white/2 text-text dark:text-text-dark',
                    )}
                >
                    <ChatMessageContent
                        parts={parts}
                        isUser={isUser}
                        isMessageStreaming={isMessageStreaming}
                        hasText={hasText}
                    />
                </div>
            )}
            <ConversationAttachmentList
                attachments={writtenAttachmentsToConversation(attachments)}
            />
        </div>
    );
}

export const ChatMessage = memo(ChatMessageInner, (prev, next) => {
    // Only re-render if the message itself changed or streaming state relevant to this message changed
    if (prev.message !== next.message) return false;
    if (prev.isLastMessage !== next.isLastMessage) return false;
    // Only care about isStreaming if this is the last message
    if (next.isLastMessage && prev.isStreaming !== next.isStreaming) return false;
    return true;
});
