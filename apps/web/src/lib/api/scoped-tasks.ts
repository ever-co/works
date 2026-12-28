import 'server-only';
import { tasksAPI, type ListTasksQuery, type Task, type TaskStatus } from './tasks';
import { countTasks, OPEN_TASK_STATUSES, type TaskCounts } from '@/lib/task-counts';
import {
    parseShownRows,
    readShownRows,
    SCOPED_TASKS_STEP,
    type ShownRowsParam,
} from '@/lib/shown-rows';

export interface ScopedTasks {
    tasks: Task[];
    total: number;
    /** Null when they could not be read: a number of the loaded rows alone would be wrong. */
    counts: TaskCounts | null;
}

async function readTotal(filter: ListTasksQuery, status: TaskStatus[]): Promise<number> {
    const page = await tasksAPI.list({ ...filter, status, limit: 1 });
    return page.meta.total;
}

async function readCounts(filter: ListTasksQuery): Promise<TaskCounts | null> {
    try {
        const [done, open] = await Promise.all([
            readTotal(filter, ['done']),
            readTotal(filter, OPEN_TASK_STATUSES),
        ]);
        return { done, open };
    } catch {
        return null;
    }
}

/**
 * The Tasks tab of a Work, Mission or Idea. `filter` decides which Tasks
 * count, `embeds` what each row carries. A failed read of the Tasks themselves
 * is not caught: the tab must never look empty because the API is down.
 */
export async function readScopedTasks(
    filter: ListTasksQuery,
    embeds: ListTasksQuery,
    shownParam: ShownRowsParam,
): Promise<ScopedTasks> {
    const shown = parseShownRows(shownParam, SCOPED_TASKS_STEP);
    const { rows: tasks, total } = await readShownRows(shown, (page) =>
        tasksAPI.list({ ...filter, ...embeds, ...page }),
    );
    const hasEveryTask = tasks.length >= total;
    const counts = hasEveryTask ? countTasks(tasks) : await readCounts(filter);
    return { tasks, total, counts };
}
