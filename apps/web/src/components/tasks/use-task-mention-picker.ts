'use client';

import { useCallback } from 'react';
import { listTaskMentionCandidatesAction } from '@/app/actions/tasks';
import {
    useMentionPicker,
    type MentionPickerState,
} from '@/components/ai/conversations/MentionPicker';

/**
 * The `@` picker of a Task's chat: the people who may read this Task and, for its owner,
 * their Agents. It writes the short name, which is what the Task chat reads as a mention.
 */
export function useTaskMentionPicker(input: {
    taskId: string;
    textareaRef: { current: HTMLTextAreaElement | null };
    onInsert: (text: string) => void;
    disabled?: boolean;
}): MentionPickerState {
    const { taskId, ...picker } = input;
    const source = useCallback(
        (query: string) => listTaskMentionCandidatesAction(taskId, query),
        [taskId],
    );
    return useMentionPicker({ ...picker, source, insertedName: 'slug' });
}
