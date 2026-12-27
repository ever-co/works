import type { Task } from '../entities/task.entity';

/** Failed fires in a row after which the owner is told once (AW-10 FR-69). */
export const SCHEDULE_FAILURES_BEFORE_NOTICE = 2;
/** Failed fires in a row after which a recurring Task pauses itself (AW-10 FR-71). */
export const SCHEDULE_FAILURES_BEFORE_PAUSE = 5;

/** What the Schedules page says about the failures of a recurring Task. */
export interface ScheduleFailures {
    /** Failed fires in a row. */
    streak: number;
    lastError: string | null;
    /** ISO instant the platform paused it for failing, null when it did not. */
    autoPausedAt: string | null;
    /** The number of failures in a row that pauses it. */
    pausesAfter: number;
}

export function scheduleFailuresOf(
    task: Pick<Task, 'recurrenceFailureStreak' | 'recurrenceLastError' | 'recurrenceAutoPausedAt'>,
): ScheduleFailures | null {
    const streak = task.recurrenceFailureStreak ?? 0;
    const autoPausedAt = task.recurrenceAutoPausedAt ?? null;
    if (streak === 0 && !autoPausedAt) return null;
    return {
        streak,
        lastError: task.recurrenceLastError ?? null,
        autoPausedAt: autoPausedAt ? autoPausedAt.toISOString() : null,
        pausesAfter: SCHEDULE_FAILURES_BEFORE_PAUSE,
    };
}
