import type { TaskChatMessage } from '@/lib/api/tasks';

/** How many messages the page reads at once, at the end of the chat and for each earlier part. */
export const TASK_CHAT_PART_SIZE = 50;

export interface TaskChatThread {
    /** The end of the chat, or all of it, in the order it was written. */
    messages: TaskChatMessage[];
    /** How many messages the whole chat has. Null when the API does not tell. */
    total: number | null;
}

/** How many messages stand before the first one that is shown. */
export function earlierCount(thread: TaskChatThread): number {
    if (thread.total === null) return 0;
    return Math.max(0, thread.total - thread.messages.length);
}

function idsOf(messages: readonly TaskChatMessage[]): Set<string> {
    return new Set(messages.map((message) => message.id));
}

export function withSentMessage(thread: TaskChatThread, sent: TaskChatMessage): TaskChatThread {
    if (thread.messages.some((message) => message.id === sent.id)) return thread;
    const total = thread.total === null ? null : thread.total + 1;
    return { messages: [...thread.messages, sent], total };
}

export function withEditedMessage(thread: TaskChatThread, edited: TaskChatMessage): TaskChatThread {
    const messages = thread.messages.map((message) => {
        if (message.id === edited.id) return edited;
        return message;
    });
    return { ...thread, messages };
}

/** Put the part of the chat that begins at `offset` in front of what is shown. */
export function withEarlierPart(
    thread: TaskChatThread,
    part: readonly TaskChatMessage[],
    offset: number,
): TaskChatThread {
    const shown = idsOf(thread.messages);
    const earlier = part.filter((message) => !shown.has(message.id));
    const messages = [...earlier, ...thread.messages];
    return { messages, total: offset + messages.length };
}

function isSameList(a: readonly TaskChatMessage[], b: readonly TaskChatMessage[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((message, index) => {
        const other = b[index];
        const isUnchanged = (message.editedAt ?? null) === (other.editedAt ?? null);
        return message.id === other.id && isUnchanged;
    });
}

/**
 * Bring the shown messages up to the end of the chat as it was just read: new
 * ones come at the end, edited ones change, deleted ones go. What was shown
 * before that part stays. When the two do not touch, because very much was
 * written meanwhile, only the part that was read is shown: a gap in the middle
 * would look like the whole chat.
 */
export function withNewestPart(
    thread: TaskChatThread,
    part: readonly TaskChatMessage[],
    total: number,
): TaskChatThread {
    const read = idsOf(part);
    const firstRead = thread.messages.findIndex((message) => read.has(message.id));
    const before = firstRead === -1 ? [] : thread.messages.slice(0, firstRead);
    const isWholeChat = part.length >= total;
    const messages = isWholeChat ? [...part] : [...before, ...part];
    if (isSameList(thread.messages, messages)) {
        return thread.total === total ? thread : { ...thread, total };
    }
    return { messages, total };
}

/** The last message at the end of the chat that was not there before. */
export function lastNewMessage(
    before: TaskChatThread,
    after: TaskChatThread,
): TaskChatMessage | null {
    const last = after.messages.at(-1);
    if (!last) return null;
    const wasThere = before.messages.some((message) => message.id === last.id);
    return wasThere ? null : last;
}
