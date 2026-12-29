import type { Task, TaskStatus } from '@/lib/api/tasks';

export interface TaskCounts {
    done: number;
    open: number;
}

/** Everything that is neither finished nor cancelled. */
export const OPEN_TASK_STATUSES: TaskStatus[] = [
    'backlog',
    'todo',
    'in_progress',
    'in_review',
    'blocked',
];

const TASK_STATUSES: readonly string[] = [...OPEN_TASK_STATUSES, 'done', 'cancelled'];

/** The status an address names, or null when it names none that exists. */
export function parseTaskStatus(param: string | string[] | null | undefined): TaskStatus | null {
    const text = Array.isArray(param) ? param[0] : param;
    if (!text || !TASK_STATUSES.includes(text)) return null;
    return text as TaskStatus;
}

export function countTasks(tasks: Task[]): TaskCounts {
    return {
        done: tasks.filter((task) => task.status === 'done').length,
        open: tasks.filter((task) => !['done', 'cancelled'].includes(task.status)).length,
    };
}
