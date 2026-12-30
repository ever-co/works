import { describe, expect, it } from 'vitest';
import type { ScheduleCalendar, ScheduleOccurrence } from '@/lib/api/schedules';
import {
    calendarWindow,
    chipsByDay,
    chipsThatFit,
    countOutcomes,
    shownWeeks,
    stepDay,
} from './schedule-calendar.shared';
import { layoutFromSearchParams, scheduleLayoutParams } from './schedules-layout.shared';

function time(scheduleId: string, expectedAt: string, outcome = 'ran'): ScheduleOccurrence {
    return {
        scheduleId,
        expectedAt,
        outcome: outcome as ScheduleOccurrence['outcome'],
        evidence: 'none',
        runId: null,
        link: null,
        durationMs: null,
        costCents: null,
        reasonKey: null,
    };
}

function calendarOf(occurrences: ScheduleOccurrence[]): ScheduleCalendar {
    const ids = [...new Set(occurrences.map((one) => one.scheduleId))];
    return {
        from: '',
        to: '',
        generatedAt: '',
        schedules: ids.map((id) => ({
            id,
            sourceType: 'agent_heartbeat',
            name: id,
            link: '/agents/1',
            cadenceRaw: null,
            cadenceHuman: '',
            status: 'active',
            agentId: null,
            agentName: null,
        })),
        occurrences,
        truncated: [],
        neverRuns: 0,
        eventDriven: 0,
        nextRunAt: null,
        degradedSources: [],
    };
}

describe('the days on screen', () => {
    it('shows the week of a day from Monday to Sunday', () => {
        const [week] = shownWeeks('week', '2026-09-20');
        expect(week).toHaveLength(7);
        expect([week[0], week[6]]).toEqual(['2026-09-14', '2026-09-20']);
    });

    it('shows a month in whole weeks, with the days around it', () => {
        const weeks = shownWeeks('month', '2026-09-16');
        expect(weeks).toHaveLength(5);
        expect([weeks[0][0], weeks[4][6]]).toEqual(['2026-08-31', '2026-10-04']);
        expect(shownWeeks('month', '2027-02-10')).toHaveLength(4);
    });

    it('steps by a week or a month, also from the last day of a long month', () => {
        expect(stepDay('week', '2026-09-20', 1)).toBe('2026-09-21');
        expect(stepDay('week', '2026-09-20', -1)).toBe('2026-09-07');
        expect(stepDay('month', '2027-01-31', 1)).toBe('2027-02-01');
        expect(stepDay('month', '2027-01-31', -1)).toBe('2026-12-01');
    });

    it('starts and ends at midnight in the time zone of the page, across a clock change', () => {
        const weeks = shownWeeks('week', '2026-10-25');
        expect(calendarWindow(weeks, 'Europe/Berlin')).toEqual({
            from: '2026-10-18T22:00:00.000Z',
            to: '2026-10-25T23:00:00.000Z',
        });
    });
});

describe('the chips of a day', () => {
    it('puts a time on the day and the hour it has in the time zone of the page', () => {
        const calendar = calendarOf([time('scan', '2026-09-14T23:30:00.000Z')]);
        const chips = chipsByDay(calendar, 'week', 'Europe/Berlin');
        expect([...chips.keys()]).toEqual(['2026-09-15']);
        expect(chips.get('2026-09-15')?.[0]).toMatchObject({ hour: 1, outcome: 'ran' });
    });

    it('gives a schedule that runs all the time one chip a day, with its failure on top', () => {
        const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
        const syncs = hours.map((hour) => {
            const outcome = hour === '07' ? 'failed' : 'ran';
            return time('sync', `2026-09-14T${hour}:00:00.000Z`, outcome);
        });
        const report = time('report', '2026-09-14T17:00:00.000Z', 'upcoming');
        const chips = chipsByDay(calendarOf([...syncs, report]), 'week', 'UTC').get('2026-09-14');
        expect(chips?.map((chip) => [chip.schedule.id, chip.times.length, chip.outcome])).toEqual([
            ['sync', 24, 'failed'],
            ['report', 1, 'upcoming'],
        ]);
        expect(countOutcomes(syncs)).toEqual([
            { outcome: 'failed', count: 1 },
            { outcome: 'ran', count: 23 },
        ]);
    });

    it('has one chip per schedule and day in a month', () => {
        const twice = ['08', '20'].map((hour) => time('scan', `2026-09-14T${hour}:00:00.000Z`));
        const chips = chipsByDay(calendarOf(twice), 'month', 'UTC').get('2026-09-14');
        expect(chips).toHaveLength(1);
        expect(chips?.[0].times).toHaveLength(2);
    });

    it('never folds away what failed', () => {
        const times = ['01', '02', '03', '04', '05'].map((hour) =>
            time(hour, `2026-09-14T${hour}:00:00.000Z`, hour === '05' ? 'failed' : 'ran'),
        );
        const chips = chipsByDay(calendarOf(times), 'week', 'UTC').get('2026-09-14') ?? [];
        const shown = chipsThatFit(chips, 3).map((chip) => chip.schedule.id);
        expect(shown).toEqual(['01', '02', '05']);
    });
});

describe('the layout in the address', () => {
    it('goes into a link and comes back the same', () => {
        const layout = { layout: 'calendar', span: 'month', day: '2026-09-14' } as const;
        const params = new URLSearchParams(scheduleLayoutParams(layout));
        expect(params.toString()).toBe('layout=calendar&span=month&day=2026-09-14');
        expect(layoutFromSearchParams(params)).toEqual(layout);
    });

    it('adds nothing for the list and drops what it does not know', () => {
        const list = layoutFromSearchParams(new URLSearchParams('layout=grid&day=2026-09-14'));
        expect(list).toEqual({ layout: 'list', span: 'week', day: null });
        expect(scheduleLayoutParams(list)).toEqual([]);
        const damaged = new URLSearchParams('layout=calendar&span=year&day=2026-02-31');
        expect(layoutFromSearchParams(damaged)).toEqual({
            layout: 'calendar',
            span: 'week',
            day: null,
        });
    });
});
