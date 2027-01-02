/** What a tool that reads the Agent's own Work has to know about its run. */
export interface OwnWorkRun {
    workId: string | null | undefined;
    /** The person the run belongs to. */
    userId: string;
    taskId?: string;
    /** The Works of the run's Task and of the Tasks above it. Missing with a Task: unknown. */
    taskWorkIds?: Array<string | null>;
    isAppWorkRun?: boolean;
}

/** The words of one tool, each the end of a sentence. */
export interface OwnWorkWords {
    /** "This Agent belongs to no Work, so there ..." */
    nothingThere: string;
    /** "This run works on an App Work, and such a run ..." */
    readsNothing: string;
    /** "This run helps with a Task outside your Work, so the ... of your Work ..." */
    notRead: string;
}

/** The Work a run may read, or one sentence that says why it reads nothing. */
export function ownWorkOf(
    run: OwnWorkRun,
    words: OwnWorkWords,
): { workId: string; refusal: null } | { workId: null; refusal: string } {
    const { workId, taskId, taskWorkIds, isAppWorkRun } = run;
    const refuse = (refusal: string) => ({ workId: null, refusal });
    if (!workId) return refuse(`This Agent belongs to no Work, so there ${words.nothingThere}.`);
    if (isAppWorkRun) {
        return refuse(`This run works on an App Work, and such a run ${words.readsNothing}.`);
    }
    if (!taskId) return { workId, refusal: null };
    if (!taskWorkIds) {
        return refuse(
            'It could not be checked which Work this Task belongs to, so nothing was read.',
        );
    }
    const isOwnWork = taskWorkIds.every((taskWorkId) => taskWorkId === workId);
    if (isOwnWork) return { workId, refusal: null };
    return refuse(`This run helps with a Task outside your Work, so the ${words.notRead}.`);
}

/**
 * A run on an App Work, or on a Task that is not part of the Agent's Work. What belongs to the
 * Agent stays out of it. A Task whose Work could not be read counts as outside.
 */
export function isOutsideOwnWork(run: OwnWorkRun): boolean {
    if (run.isAppWorkRun) return true;
    if (!run.workId || !run.taskId) return false;
    if (!run.taskWorkIds) return true;
    return run.taskWorkIds.some((taskWorkId) => taskWorkId !== run.workId);
}
