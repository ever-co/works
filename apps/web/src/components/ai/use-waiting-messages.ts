'use client';

import { useCallback, useRef, useState } from 'react';
import type { UIMessage } from '@ai-sdk/react';
import {
    formatAttachmentsBlock,
    splitAttachmentsBlock,
    type ChatAttachmentRef,
} from '@/lib/ai/attachments';

export interface UnsentMessage {
    readonly text: string;
    readonly attachments: ReadonlyArray<ChatAttachmentRef>;
}

export interface OutgoingMessage extends UnsentMessage {
    readonly id: string;
}

/** The message as the chat shows it and as the model reads it. */
export function toUserMessage({ id, text, attachments }: OutgoingMessage): UIMessage {
    const body = text + formatAttachmentsBlock(attachments);
    return { id, role: 'user', parts: [{ type: 'text', text: body }] };
}

/** What the person wrote. A prompt from another page brings its files inside the text. */
export function writtenMessage(message: OutgoingMessage): UnsentMessage {
    const { text, attachments } = splitAttachmentsBlock(message.text);
    return { text, attachments: [...attachments, ...message.attachments] };
}

function together(earlier: UnsentMessage | null, later: UnsentMessage): UnsentMessage {
    if (!earlier) return later;
    const texts = [earlier.text, later.text].filter(Boolean);
    return {
        text: texts.join('\n\n'),
        attachments: [...earlier.attachments, ...later.attachments],
    };
}

/**
 * Messages that wait until their conversation exists. The first message of a chat creates
 * it. Until then the chat shows the message from here, and a message that could not go out
 * comes back as `unsent`.
 */
export function useWaitingMessages() {
    const waitingRef = useRef<ReadonlyArray<OutgoingMessage>>([]);
    const [waiting, setWaiting] = useState<ReadonlyArray<OutgoingMessage>>([]);
    const [unsent, setUnsent] = useState<UnsentMessage | null>(null);

    const update = useCallback((next: ReadonlyArray<OutgoingMessage>) => {
        waitingRef.current = next;
        setWaiting(next);
    }, []);

    const hold = useCallback(
        (message: OutgoingMessage) => update([...waitingRef.current, message]),
        [update],
    );

    /** Ends the wait of a message. False when it was given back in the meantime. */
    const release = useCallback(
        (message: OutgoingMessage): boolean => {
            const isWaiting = waitingRef.current.includes(message);
            if (isWaiting) update(waitingRef.current.filter((other) => other !== message));
            return isWaiting;
        },
        [update],
    );

    const giveBack = useCallback(
        (message: OutgoingMessage): boolean => {
            const wasWaiting = release(message);
            if (wasWaiting) setUnsent((earlier) => together(earlier, writtenMessage(message)));
            return wasWaiting;
        },
        [release],
    );

    const giveAllBack = useCallback(() => {
        waitingRef.current.forEach((message) => giveBack(message));
    }, [giveBack]);

    const takeUnsent = useCallback(() => setUnsent(null), []);

    return { waiting, unsent, hold, release, giveBack, giveAllBack, takeUnsent };
}
