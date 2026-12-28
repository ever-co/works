import type { Task } from '@/lib/api/tasks';

/** The sub-task list on the page of a Task. */
export const TASK_SUBTASKS_ANCHOR = 'sub-tasks';

function doneCount(status: Task['status']): number {
    return status === 'done' ? 1 : 0;
}

/**
 * The cards of a board after one of them moved. When it is a sub-task that is done now, or no
 * longer, the card of its parent counts it at once.
 */
export function withMovedTask(
    tasks: Task[],
    taskId: string,
    moved: Pick<Task, 'status' | 'updatedAt'>,
): Task[] {
    const before = tasks.find((task) => task.id === taskId);
    if (!before) return tasks;
    const doneChange = doneCount(moved.status) - doneCount(before.status);

    return tasks.map((task) => {
        if (task.id === taskId) return { ...task, ...moved };
        const isParent = task.id === before.parentTaskId;
        if (!isParent || !task.subtasks) return task;
        const done = task.subtasks.done + doneChange;
        return { ...task, subtasks: { ...task.subtasks, done } };
    });
}
