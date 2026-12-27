'use server';

import { redirect } from 'next/navigation';
import { taskWatchAPI } from '@/lib/api/task-watch';
import type { TaskWatchState } from '@/lib/api/task-watch.shared';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** `null` = the API refused or did not answer: the button then says that nothing changed. */
export type TaskWatchAnswer = TaskWatchState | null;

async function answerOf(call: () => Promise<TaskWatchState>): Promise<TaskWatchAnswer> {
    // Security: verify session server-side before reading or changing data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    try {
        return await call();
    } catch (err) {
        console.error('task watch failed', err);
        return null;
    }
}

export async function getTaskWatchStateAction(taskId: string): Promise<TaskWatchAnswer> {
    return answerOf(() => taskWatchAPI.state(taskId));
}

export async function setTaskWatchAction(
    taskId: string,
    watching: boolean,
): Promise<TaskWatchAnswer> {
    if (watching) return answerOf(() => taskWatchAPI.watch(taskId));
    return answerOf(() => taskWatchAPI.unwatch(taskId));
}
