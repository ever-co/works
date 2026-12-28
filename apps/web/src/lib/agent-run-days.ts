import type { RunCalendarDay } from '@ever-works/contracts';

export const RUN_CHART_DAYS = 30;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The `count` calendar dates (`YYYY-MM-DD`) up to and including `today`, oldest first. */
export function calendarDaysUntil(today: string, count: number): string[] {
    const lastDay = Date.parse(`${today}T00:00:00Z`);
    return Array.from({ length: count }, (_, index) => {
        const daysBack = count - 1 - index;
        return new Date(lastDay - daysBack * ONE_DAY_MS).toISOString().slice(0, 10);
    });
}

/** The months (`YYYY-MM`) these dates fall in, oldest first. */
export function monthsOfDays(days: readonly string[]): string[] {
    return [...new Set(days.map((day) => day.slice(0, 7)))];
}

/** One entry per date, also for the dates nothing ran on. */
export function fillRunDays(
    days: readonly string[],
    counted: readonly RunCalendarDay[],
): RunCalendarDay[] {
    const byDate = new Map(counted.map((day) => [day.date, day]));
    return days.map((date) => byDate.get(date) ?? { date, runs: 0, failures: 0 });
}

export function sumRunDays(days: readonly RunCalendarDay[]): { runs: number; failures: number } {
    return days.reduce(
        (sum, day) => ({ runs: sum.runs + day.runs, failures: sum.failures + day.failures }),
        { runs: 0, failures: 0 },
    );
}
