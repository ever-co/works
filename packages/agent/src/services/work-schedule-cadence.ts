import { WorkScheduleCadence } from '../entities/types';

/** The time a Work's cadence names after `from`: the hourly ones start at a full hour. */
export function nextWorkCadenceRun(
    cadence: WorkScheduleCadence | string | null | undefined,
    from: Date,
): Date {
    const next = new Date(from);
    switch (cadence) {
        case WorkScheduleCadence.HOURLY:
            // Snap to the start of the current hour, then advance by one hour.
            // This prevents drift when generation time varies and keeps runs
            // aligned to clean hour boundaries (e.g. 14:00, 15:00, 16:00).
            next.setMinutes(0, 0, 0);
            next.setHours(next.getHours() + 1);
            break;
        case WorkScheduleCadence.EVERY_3_HOURS:
            next.setMinutes(0, 0, 0);
            next.setHours(next.getHours() + 3);
            break;
        case WorkScheduleCadence.EVERY_8_HOURS:
            next.setMinutes(0, 0, 0);
            next.setHours(next.getHours() + 8);
            break;
        case WorkScheduleCadence.EVERY_12_HOURS:
            next.setMinutes(0, 0, 0);
            next.setHours(next.getHours() + 12);
            break;
        case WorkScheduleCadence.DAILY:
            next.setDate(next.getDate() + 1);
            break;
        case WorkScheduleCadence.WEEKLY:
            next.setDate(next.getDate() + 7);
            break;
        case WorkScheduleCadence.MONTHLY:
            next.setMonth(next.getMonth() + 1);
            break;
    }
    return next;
}
