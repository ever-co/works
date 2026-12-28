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

export function countTasks(tasks: Task[]): TaskCounts {
    return {
        done: tasks.filter((task) => task.status === 'done').length,
        open: tasks.filter((task) => !['done', 'cancelled'].includes(task.status)).length,
    };
}
