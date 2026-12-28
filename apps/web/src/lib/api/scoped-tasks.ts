import 'server-only';
import { tasksAPI, type ListTasksQuery, type Task, type TaskStatus } from './tasks';
import { unstable_rethrow } from 'next/navigation';
import {
    countTasks,
    OPEN_TASK_STATUSES,
    parseTaskStatus,
    type TaskCounts,
} from '@/lib/task-counts';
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
    /** The Tasks with the status in the address. Null without one, or when `tasks` has every Task. */
    withStatus: TasksWithStatus | null;
}

export interface TasksWithStatus {
    status: TaskStatus;
    /** Null when they could not be read. */
    tasks: Task[] | null;
    total: number;
}

export interface ScopedTasksAddress {
    shown?: ShownRowsParam;
    status?: string | string[] | null;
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

/** A failed read costs only the narrowed list, not the board and the numbers beside it. */
async function readWithStatus(
    query: ListTasksQuery,
    status: TaskStatus,
    shown: number,
): Promise<TasksWithStatus> {
    try {
        const { rows: tasks, total } = await readShownRows(shown, (page) =>
            tasksAPI.list({ ...query, status, ...page }),
        );
        return { status, tasks, total };
    } catch (error) {
        unstable_rethrow(error);
        console.error(`[scoped-tasks] The Tasks with the status ${status} failed to load`, error);
        return { status, tasks: null, total: 0 };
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
    address: ScopedTasksAddress,
): Promise<ScopedTasks> {
    const shown = parseShownRows(address.shown, SCOPED_TASKS_STEP);
    const status = parseTaskStatus(address.status);
    const { rows: tasks, total } = await readShownRows(shown, (page) =>
        tasksAPI.list({ ...filter, ...embeds, ...page }),
    );
    const hasEveryTask = tasks.length >= total;
    if (hasEveryTask) return { tasks, total, counts: countTasks(tasks), withStatus: null };
    const [counts, withStatus] = await Promise.all([
        readCounts(filter),
        status ? readWithStatus({ ...filter, ...embeds }, status, shown) : null,
    ]);
    return { tasks, total, counts, withStatus };
}
