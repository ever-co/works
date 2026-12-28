import { describe, expect, it } from 'vitest';
import { calendarDaysUntil, fillRunDays, monthsOfDays, sumRunDays } from './agent-run-days';

describe('the days of the run chart', () => {
    it('ends today and reaches over the turn of the year', () => {
        const days = calendarDaysUntil('2027-01-02', 30);

        expect(days).toHaveLength(30);
        expect(days[0]).toBe('2026-12-04');
        expect(days[29]).toBe('2027-01-02');
        expect(monthsOfDays(days)).toEqual(['2026-12', '2027-01']);
    });

    it('needs three months around a short February', () => {
        expect(monthsOfDays(calendarDaysUntil('2027-03-01', 30))).toEqual([
            '2027-01',
            '2027-02',
            '2027-03',
        ]);
    });

    it('shows a day without runs as zero and leaves out days before the first', () => {
        const days = fillRunDays(
            ['2026-12-27', '2026-12-28'],
            [
                { date: '2026-12-01', runs: 9, failures: 9 },
                { date: '2026-12-28', runs: 4, failures: 1 },
            ],
        );

        expect(days).toEqual([
            { date: '2026-12-27', runs: 0, failures: 0 },
            { date: '2026-12-28', runs: 4, failures: 1 },
        ]);
        expect(sumRunDays(days)).toEqual({ runs: 4, failures: 1 });
    });
});
