export const RUN_TASK_READER = 'RUN_TASK_READER';

export interface RunTask {
    workId?: string | null;
    parentTaskId?: string | null;
    missionId?: string | null;
    ideaId?: string | null;
    title?: string | null;
    description?: string | null;
}

/** How a run reads its own Task. Bound by the API to `TaskRepository`. */
export interface RunTaskReader {
    findById(id: string): Promise<RunTask | null>;
}

const MAX_TASKS_ABOVE = 25;

/**
 * The Works of a Task and of every Task above it, with `null` for a Task without a Work. The ones
 * above count too, since a delegated run works for the Task above its own. Throws when one of them
 * cannot be read.
 */
export async function readTaskWorkIds(
    reader: RunTaskReader,
    taskId: string,
): Promise<Array<string | null>> {
    const workIds = new Set<string | null>();
    let nextId: string | null = taskId;
    for (let read = 0; nextId; read += 1) {
        if (read > MAX_TASKS_ABOVE) throw new Error(`Task ${taskId} has too many Tasks above it`);
        const task = await reader.findById(nextId);
        if (!task) throw new Error(`Task ${nextId} could not be found`);
        workIds.add(task.workId ?? null);
        nextId = task.parentTaskId ?? null;
    }
    return [...workIds];
}
