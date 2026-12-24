import type { TaskChatMessage } from '@/lib/api/tasks';
import {
    authorIdFragment,
    taskChatAuthorLabel,
    type TaskChatAuthorWords,
} from './task-chat-author';

interface TaskChatAuthorNameProps {
    message: TaskChatMessage;
    words: TaskChatAuthorWords;
}

/** The author of a chat message: a name or a word in the text font, the start of an id in the code font. */
export function TaskChatAuthorName({ message, words }: TaskChatAuthorNameProps) {
    const label = taskChatAuthorLabel(message, words);
    if (label === authorIdFragment(message)) {
        return <span className="font-mono">{label}</span>;
    }
    return <span>{label}</span>;
}
