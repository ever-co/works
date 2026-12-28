'use server';

import { redirect } from 'next/navigation';
import { ApiResponseError } from '@/lib/api/server-api';
import { taskLinksAPI } from '@/lib/api/task-links';
import type { NewTaskLinkKind, TaskLink } from '@/lib/api/task-links.shared';
import { tasksAPI } from '@/lib/api/tasks';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** Why a link was not made or removed: `circle` and `exists` have a text of their own. */
export type TaskLinkRefusal = 'circle' | 'exists' | 'failed';
export type TaskLinkResult = { ok: true } | { ok: false; reason: TaskLinkRefusal };

export interface TaskToLink {
    id: string;
    slug: string;
    title: string;
    status: TaskLink['task']['status'];
}
export type TasksToLinkResult = { ok: true; tasks: TaskToLink[]; hasMore: boolean } | { ok: false };

const TASKS_TO_LINK_LIMIT = 50;

async function requireSession(): Promise<void> {
    // Security: verify session server-side before reading or changing data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
}

function refusalOf(err: unknown): TaskLinkRefusal {
    if (!(err instanceof ApiResponseError)) return 'failed';
    if (err.code === 'TASK_BLOCK_CYCLE') return 'circle';
    if (err.statusCode === 409) return 'exists';
    return 'failed';
}

async function resultOf(change: Promise<unknown>): Promise<TaskLinkResult> {
    try {
        await change;
        return { ok: true };
    } catch (err) {
        console.error('task link change failed', err);
        return { ok: false, reason: refusalOf(err) };
    }
}

export async function addTaskLinkAction(
    taskId: string,
    kind: NewTaskLinkKind,
    otherTaskId: string,
): Promise<TaskLinkResult> {
    await requireSession();
    return resultOf(taskLinksAPI.add(taskId, kind, otherTaskId));
}

export async function removeTaskLinkAction(
    link: Pick<TaskLink, 'id' | 'kind' | 'heldByTaskId'>,
): Promise<TaskLinkResult> {
    await requireSession();
    return resultOf(taskLinksAPI.remove(link));
}

/** The person's own Tasks to choose from: both ends of a link belong to the one who makes it. */
export async function findTasksToLinkAction(
    taskId: string,
    search: string,
): Promise<TasksToLinkResult> {
    await requireSession();
    try {
        const { data, meta } = await tasksAPI.list({
            limit: TASKS_TO_LINK_LIMIT,
            search: search.trim() || undefined,
        });
        const tasks = data
            .filter((task) => task.id !== taskId)
            .map(({ id, slug, title, status }) => ({ id, slug, title, status }));
        return { ok: true, tasks, hasMore: meta.total > data.length };
    } catch (err) {
        console.error('tasks to link failed', err);
        return { ok: false };
    }
}
