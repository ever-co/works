'use client';

import { useRef, useState } from 'react';
import type { SaveTaskDetailsResult } from '@/app/actions/tasks';
import type { Task } from '@/lib/api/tasks';

interface SavedTask {
    readonly before: Task;
    readonly after: Task;
}

function latestTask(task: Task, saved: SavedTask | null): Task {
    if (saved?.before !== task) return task;
    return saved.after;
}

/**
 * Saves one field of a Task from its page. `latest` is the Task as the API answered it, until
 * the page has read the Task again. A second save while one is on its way is not sent.
 */
export function useTaskSave(task: Task, failedText: string) {
    const [saved, setSaved] = useState<SavedTask | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const isSending = useRef(false);

    const save = async (send: () => Promise<SaveTaskDetailsResult>): Promise<boolean> => {
        if (isSending.current) return false;
        isSending.current = true;
        setSaving(true);
        setError(null);
        const result = await send().catch((): SaveTaskDetailsResult => ({
            ok: false,
            message: '',
        }));
        isSending.current = false;
        setSaving(false);
        if (!result.ok) {
            setError(result.message || failedText);
            return false;
        }
        setSaved({ before: task, after: result.task });
        return true;
    };

    return { latest: latestTask(task, saved), saving, error, setError, save };
}
