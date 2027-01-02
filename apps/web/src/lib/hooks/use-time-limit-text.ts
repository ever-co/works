import { useCallback } from 'react';
import { useFormatter } from 'next-intl';

type TimeLimitUnit = 'second' | 'minute' | 'hour';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** Minutes below two hours, full hours from there on, seconds only when they are left over. */
export function timeLimitUnit(seconds: number): { value: number; unit: TimeLimitUnit } {
    const isFullHours = seconds >= 2 * HOUR && seconds % HOUR === 0;
    if (isFullHours) return { value: seconds / HOUR, unit: 'hour' };
    const isFullMinutes = seconds % MINUTE === 0;
    if (isFullMinutes) return { value: seconds / MINUTE, unit: 'minute' };
    return { value: seconds, unit: 'second' };
}

/** A time limit in the language of the page: `60 minutes`, `2 hours`. */
export function useTimeLimitText(): (seconds: number) => string {
    const format = useFormatter();

    return useCallback(
        (seconds: number) => {
            const { value, unit } = timeLimitUnit(seconds);
            return format.number(value, { style: 'unit', unit, unitDisplay: 'long' });
        },
        [format],
    );
}
