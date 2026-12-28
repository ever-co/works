import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ScheduleCalendar, ScheduleOccurrence } from '@/lib/api/schedules';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/dashboard/schedules', () => ({ getScheduleCalendar: vi.fn() }));
vi.mock('@/components/time-zone/PageTimeZone', () => ({ usePageTimeZone: () => 'UTC' }));
let isWide = true;
vi.mock('@/lib/hooks/use-media-query', () => ({ useMediaQuery: () => isWide }));

import { getScheduleCalendar } from '@/app/actions/dashboard/schedules';
import { SchedulesCalendarView } from './SchedulesCalendarView';
import { EMPTY_SCHEDULE_FILTERS } from './schedules-filters.shared';
import type { SchedulesLayout } from './schedules-layout.shared';

/** A Wednesday. */
const NOW = new Date('2026-09-16T12:00:00.000Z');
const SCAN = 'agent_heartbeat:1';
const MISSION = 'mission_tick:2';

function time(values: Partial<ScheduleOccurrence>): ScheduleOccurrence {
    return {
        scheduleId: SCAN,
        expectedAt: '2026-09-14T09:00:00.000Z',
        outcome: 'upcoming',
        evidence: 'none',
        runId: null,
        link: null,
        durationMs: null,
        costCents: null,
        reasonKey: null,
        ...values,
    };
}

function calendarOf(
    occurrences: ScheduleOccurrence[],
    values: Partial<ScheduleCalendar> = {},
): ScheduleCalendar {
    const entry = { cadenceRaw: null, cadenceHuman: 'Daily', status: 'active' } as const;
    return {
        from: '2026-09-14T00:00:00.000Z',
        to: '2026-09-21T00:00:00.000Z',
        generatedAt: NOW.toISOString(),
        schedules: [
            {
                ...entry,
                id: SCAN,
                sourceType: 'agent_heartbeat',
                name: 'Morning inbox scan',
                link: '/agents/1',
                agentId: '1',
                agentName: 'Inbox agent',
            },
            {
                ...entry,
                id: MISSION,
                sourceType: 'mission_tick',
                name: 'Weekly idea scan',
                link: '/missions/2',
                agentId: null,
                agentName: null,
            },
        ],
        occurrences,
        truncated: [],
        neverRuns: 0,
        eventDriven: 0,
        nextRunAt: null,
        degradedSources: [],
        ...values,
    };
}

const answerWith = (calendar: ScheduleCalendar) =>
    vi.mocked(getScheduleCalendar).mockResolvedValue({ ok: true, calendar });

const onClearFilters = vi.fn();
const onLayoutChange = vi.fn();

function Host({ initial, q }: { initial: SchedulesLayout; q: string }) {
    const [layout, setLayout] = useState(initial);
    const [filters] = useState({ ...EMPTY_SCHEDULE_FILTERS, q });
    return (
        <SchedulesCalendarView
            filters={filters}
            layout={layout}
            onLayoutChange={(next) => {
                onLayoutChange(next);
                setLayout(next);
            }}
            onClearFilters={onClearFilters}
        />
    );
}

function show(layout: Partial<SchedulesLayout> = {}, q = '') {
    const initial = { layout: 'calendar', span: 'week', day: null, ...layout } as SchedulesLayout;
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Host initial={initial} q={q} />
        </NextIntlClientProvider>,
    );
}

describe('SchedulesCalendarView', () => {
    beforeEach(() => {
        isWide = true;
        vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
        vi.clearAllMocks();
    });

    afterEach(() => vi.useRealTimers());

    it('draws the week as a table and names each time with its schedule, moment and outcome', async () => {
        answerWith(
            calendarOf([
                time({ outcome: 'ran' }),
                time({ expectedAt: '2026-09-15T09:00:00.000Z', outcome: 'did-not-run' }),
                time({
                    scheduleId: MISSION,
                    expectedAt: '2026-09-15T17:00:00.000Z',
                    outcome: 'unknown',
                }),
                time({ expectedAt: '2026-09-17T09:00:00.000Z' }),
            ]),
        );
        show();
        const table = await screen.findByTestId('schedules-calendar-week');
        expect(within(table).getAllByRole('columnheader')).toHaveLength(8);
        const hours = within(table).getAllByRole('rowheader');
        expect(hours.map((cell) => cell.textContent)).toEqual(['09:00 AM', '05:00 PM']);
        const names = within(table)
            .getAllByTestId('schedule-occurrence')
            .map((chip) => chip.getAttribute('aria-label'));
        expect(names).toEqual([
            'Morning inbox scan, Mon, Sep 14, 09:00 AM, Ran',
            'Morning inbox scan, Tue, Sep 15, 09:00 AM, Did not run',
            'Morning inbox scan, Thu, Sep 17, 09:00 AM, Planned',
            'Weekly idea scan, Tue, Sep 15, 05:00 PM, Unknown',
        ]);
        expect(getScheduleCalendar).toHaveBeenCalledWith({
            from: '2026-09-14T00:00:00.000Z',
            to: '2026-09-21T00:00:00.000Z',
        });
    });

    it('opens a panel with the outcome and the links to the schedule and the run', async () => {
        answerWith(
            calendarOf([
                time({
                    outcome: 'failed',
                    evidence: 'run',
                    runId: 'run-7',
                    durationMs: 242_000,
                    costCents: 11,
                }),
            ]),
        );
        show();
        fireEvent.click(await screen.findByTestId('schedule-occurrence'));
        const panel = await screen.findByTestId('schedule-occurrence-panel');
        expect(panel).toHaveTextContent('Inbox agent');
        expect(panel).toHaveTextContent('Failed');
        expect(panel).toHaveTextContent('4m 2s · $0.11');
        const links = within(panel).getAllByRole('link');
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
            '/agents/activity/run-7',
            '/agents/1',
        ]);
    });

    it('steps through the weeks, comes back to today and changes to the month', async () => {
        answerWith(calendarOf([time({})]));
        show();
        await screen.findByTestId('schedules-calendar-week');
        fireEvent.click(screen.getByTestId('schedules-calendar-next'));
        expect(onLayoutChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ day: '2026-09-21' }),
        );
        await waitFor(() =>
            expect(getScheduleCalendar).toHaveBeenLastCalledWith({
                from: '2026-09-21T00:00:00.000Z',
                to: '2026-09-28T00:00:00.000Z',
            }),
        );
        fireEvent.click(screen.getByTestId('schedules-calendar-today'));
        expect(onLayoutChange).toHaveBeenLastCalledWith(expect.objectContaining({ day: null }));
        fireEvent.click(screen.getByTestId('schedules-calendar-span-month'));
        expect(await screen.findByTestId('schedules-calendar-month')).toBeInTheDocument();
        expect(screen.getByTestId('schedules-calendar-label')).toHaveTextContent('September 2026');
    });

    it('folds a crowded day and opens it on request', async () => {
        const hours = ['01', '02', '03', '04', '05'];
        answerWith({
            ...calendarOf(
                hours.map((hour) =>
                    time({ scheduleId: hour, expectedAt: `2026-09-14T${hour}:00:00.000Z` }),
                ),
            ),
            schedules: hours.map((id) => ({
                ...calendarOf([]).schedules[0],
                id,
                name: `Report ${id}`,
            })),
        });
        show({ span: 'month' });
        const more = await screen.findByRole('button', { name: '+2 more' });
        expect(screen.getAllByTestId('schedule-occurrence')).toHaveLength(3);
        fireEvent.click(more);
        expect(screen.getAllByTestId('schedule-occurrence')).toHaveLength(5);
    });

    it('lists the days one below the other on a phone', async () => {
        isWide = false;
        answerWith(calendarOf([time({}), time({ expectedAt: '2026-09-17T09:00:00.000Z' })]));
        show();
        await screen.findByTestId('schedules-calendar-days');
        const days = screen.getAllByRole('heading', { level: 4 });
        expect(days.map((day) => day.textContent)).toEqual([
            'Monday, September 14',
            'Thursday, September 17',
        ]);
    });

    it('says when the next time is and goes there', async () => {
        answerWith(calendarOf([], { nextRunAt: '2026-10-05T07:00:00.000Z' }));
        show();
        const empty = await screen.findByTestId('schedules-calendar-empty');
        expect(empty).toHaveTextContent('The next planned time is Mon, Oct 5, 07:00 AM.');
        expect(within(empty).queryByText('Clear filters')).not.toBeInTheDocument();
        fireEvent.click(screen.getByTestId('schedules-calendar-jump'));
        expect(onLayoutChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ day: '2026-10-05' }),
        );
    });

    it('offers to clear the filters when they leave nothing', async () => {
        answerWith(calendarOf([]));
        show({}, 'garden');
        fireEvent.click(await screen.findByText('Clear filters'));
        expect(onClearFilters).toHaveBeenCalled();
        expect(getScheduleCalendar).toHaveBeenCalledWith(expect.objectContaining({ q: 'garden' }));
    });

    it('names what did not fit, what runs on an event and what could not be read', async () => {
        answerWith(
            calendarOf([time({})], {
                truncated: [{ scheduleId: SCAN, shown: 500 }],
                eventDriven: 2,
                degradedSources: ['mission_tick'],
            }),
        );
        show();
        expect(await screen.findByTestId('schedules-calendar-cut')).toHaveTextContent(
            'only the first ones are shown: Morning inbox scan',
        );
        expect(screen.getByText(/run on an event.*2$/)).toBeInTheDocument();
        const notice = screen.getByTestId('schedules-degraded-notice');
        expect(notice).toHaveTextContent('Mission tick');
        expect(notice).toHaveTextContent('marked as unknown');
    });

    it('says that it failed and reads again on request', async () => {
        vi.mocked(getScheduleCalendar).mockResolvedValueOnce({ ok: false });
        show();
        const failed = await screen.findByTestId('schedules-calendar-failed');
        answerWith(calendarOf([time({})]));
        fireEvent.click(within(failed).getByRole('button', { name: 'Retry' }));
        expect(await screen.findByTestId('schedules-calendar-week')).toBeInTheDocument();
    });
});
