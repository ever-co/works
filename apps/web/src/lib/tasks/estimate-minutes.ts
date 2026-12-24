import type { FieldNumber } from '@/lib/hooks/use-number-value';

/** `@Max` on `estimateMinutes` in the API's CreateTaskDto and UpdateTaskDto. */
export const MAX_ESTIMATE_MINUTES = 525600;

/** Whether the API takes this estimate. An empty field is `null` and means that there is none. */
export function isEstimateMinutes(value: FieldNumber): value is number | null {
    if (value === null) return true;
    if (typeof value !== 'number') return false;
    return Number.isInteger(value) && value >= 0 && value <= MAX_ESTIMATE_MINUTES;
}
