import type { FleetScheduleView } from '@ever-works/contracts';
import type { Task } from '../entities/task.entity';
import { WorkSchedule, WorkSchedulePauseReason } from '../entities/work-schedule.entity';
import { GenerateStatusType, WorkScheduleStatus } from '../entities/types';

/**
 * Why a Schedule stopped without a person. `unknown`: a Work's schedule that was paused before the
 * reason was recorded, and whose last run failed.
 */
export type ScheduleStopReason = 'failures' | 'plan' | 'source' | 'unknown';

/** A pause nobody asked for. A Schedule somebody paused on purpose has none. */
export interface ScheduleStop {
    reason: ScheduleStopReason;
    /** ISO instant it stopped, null when it was not recorded. */
    at: string | null;
    /** Failures in a row, when they are the reason. */
    failures: number | null;
}

type WorkScheduleFacts = Pick<
    WorkSchedule,
    'status' | 'pausedReason' | 'pausedAt' | 'lastRunStatus' | 'failureCount'
>;

export function stopOfWorkSchedule(schedule: WorkScheduleFacts): ScheduleStop | null {
    if (schedule.status !== WorkScheduleStatus.PAUSED) return null;
    const at = schedule.pausedAt?.toISOString() ?? null;
    switch (schedule.pausedReason) {
        case WorkSchedulePauseReason.PERSON:
            return null;
        case WorkSchedulePauseReason.FAILURES:
            return { reason: 'failures', at, failures: schedule.failureCount };
        case WorkSchedulePauseReason.PLAN:
            return { reason: 'plan', at, failures: null };
        case WorkSchedulePauseReason.SOURCE:
            return { reason: 'source', at, failures: null };
        default: {
            const didLastRunFail = schedule.lastRunStatus === GenerateStatusType.ERROR;
            return didLastRunFail ? { reason: 'unknown', at: null, failures: null } : null;
        }
    }
}

export function stopOfRecurringTask(
    task: Pick<Task, 'recurrencePausedAt' | 'recurrenceAutoPausedAt' | 'recurrenceFailureStreak'>,
): ScheduleStop | null {
    if (!task.recurrencePausedAt || !task.recurrenceAutoPausedAt) return null;
    return {
        reason: 'failures',
        at: task.recurrenceAutoPausedAt.toISOString(),
        failures: task.recurrenceFailureStreak ?? 0,
    };
}

export function stopOfNodeSchedule(
    schedule: Pick<FleetScheduleView, 'enabled' | 'pausedAt' | 'pausedReason' | 'failureStreak'>,
): ScheduleStop | null {
    if (schedule.enabled || schedule.pausedReason !== 'failures') return null;
    return { reason: 'failures', at: schedule.pausedAt, failures: schedule.failureStreak };
}
