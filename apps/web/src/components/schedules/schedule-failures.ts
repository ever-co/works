import type { ScheduleFailures } from '@/lib/api/schedules';

/** One failure can be bad luck; from two in a row the row says so. */
const FAILURES_WORTH_SHOWING = 2;

/** True for a schedule that failed more than once in a row, or that the platform paused for failing. */
export function keepsFailing(
    failures: ScheduleFailures | null | undefined,
): failures is ScheduleFailures {
    if (!failures) return false;
    const wasPausedForFailing = Boolean(failures.autoPausedAt);
    const failedInARow = failures.streak >= FAILURES_WORTH_SHOWING;
    return wasPausedForFailing || failedInARow;
}
