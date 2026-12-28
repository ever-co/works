import { isRunLedgerCalendarDate } from '@ever-works/contracts';

/**
 * How the Schedules view is laid out: the list, or a calendar of a week or a
 * month. Kept in the address beside the filters, so a link opens the same
 * days. Plain module, so the server page can read it too.
 */
export interface SchedulesLayout {
    layout: 'list' | 'calendar';
    span: CalendarSpan;
    /** A `YYYY-MM-DD` inside the shown week or month. Null follows today. */
    day: string | null;
}

export type CalendarSpan = 'week' | 'month';

export const DEFAULT_SCHEDULES_LAYOUT: SchedulesLayout = {
    layout: 'list',
    span: 'week',
    day: null,
};

export const SCHEDULES_LAYOUT_PARAMS = ['layout', 'span', 'day'] as const;

/** The layout of a link. Anything that is not a known value falls back to the default. */
export function layoutFromSearchParams(params: URLSearchParams | null): SchedulesLayout {
    if (params?.get('layout') !== 'calendar') return DEFAULT_SCHEDULES_LAYOUT;
    const span = params.get('span') === 'month' ? 'month' : 'week';
    const day = params.get('day');
    return { layout: 'calendar', span, day: isRunLedgerCalendarDate(day) ? day : null };
}

/** The layout as query parameters. The list writes none, so its links stay as they were. */
export function scheduleLayoutParams(state: SchedulesLayout): Array<[string, string]> {
    if (state.layout === 'list') return [];
    const pairs: Array<[string, string]> = [['layout', 'calendar']];
    if (state.span === 'month') pairs.push(['span', 'month']);
    if (state.day) pairs.push(['day', state.day]);
    return pairs;
}
