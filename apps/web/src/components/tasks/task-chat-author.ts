import type { TaskChatMessage } from '@/lib/api/tasks';

/** The words the Task page writes for authors without a name of their own, in the reader's language. */
export interface TaskChatAuthorWords {
    system: string;
    deletedPerson: string;
    deletedAgent: string;
}

function deletedAuthorWord(message: TaskChatMessage, words: TaskChatAuthorWords): string {
    if (message.authorType === 'agent') {
        return words.deletedAgent;
    }
    return words.deletedPerson;
}

function integrationName(message: TaskChatMessage): string | undefined {
    if (message.authorType !== 'integration') {
        return undefined;
    }
    return message.externalAuthor?.name || undefined;
}

/** The start of the author's id, which the page shows when it has no name or word for them. */
export function authorIdFragment(message: TaskChatMessage): string {
    const id = message.authorId ?? '';
    return `${id.slice(0, 8)}…`;
}

/**
 * Who wrote a chat message, as the Task page shows it: an integration's own name, the app for
 * its own posts, the author's name, a neutral word for an author who is gone, else the start
 * of the author's id.
 */
export function taskChatAuthorLabel(message: TaskChatMessage, words: TaskChatAuthorWords): string {
    const fromIntegration = integrationName(message);
    if (fromIntegration) {
        return fromIntegration;
    }
    if (message.authorType === 'system' || !message.authorId) {
        return words.system;
    }
    if (message.authorName) {
        return message.authorName;
    }
    if (message.authorDeleted) {
        return deletedAuthorWord(message, words);
    }
    return authorIdFragment(message);
}
