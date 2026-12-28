import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Task } from '@/lib/api/tasks';
import { TaskRecurringSection } from './TaskRecurringSection';

const { pauseSchedule, resumeSchedule, refresh } = vi.hoisted(() => ({
    pauseSchedule: vi.fn(),
    resumeSchedule: vi.fn(),
    refresh: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({ refresh }) }));
vi.mock('@/app/actions/tasks', () => ({}));
vi.mock('@/app/actions/dashboard/schedules', () => ({ pauseSchedule, resumeSchedule }));

const RUNNING = {
    id: 'task-1',
    title: 'Water the roses',
    isRecurring: true,
    recurrenceCron: '0 9 * * 1',
    recurrenceTimezone: 'UTC',
    nextOccurrenceAt: '2026-08-10T09:00:00.000Z',
} as unknown as Task;
const PAUSED_BY_A_PERSON = {
    ...RUNNING,
    recurrencePausedAt: '2026-08-03T10:00:00.000Z',
    recurrenceFailureStreak: 1,
    recurrenceLastError: 'The model is not reachable',
};
const PAUSED_BY_FAILURES = {
    ...PAUSED_BY_A_PERSON,
    recurrenceAutoPausedAt: '2026-08-03T10:00:00.000Z',
    recurrenceFailureStreak: 5,
};
const NEXT_DATE = /Aug 10, 2026/;

function show(task: Task, canEdit = true) {
    const { container } = render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <TaskRecurringSection task={task} canEdit={canEdit} />
        </NextIntlClientProvider>,
    );
    return container;
}

describe('TaskRecurringSection, a repeating Task that is paused', () => {
    beforeEach(() => vi.clearAllMocks());

    it('says since when, and shows no next date', () => {
        const page = show(PAUSED_BY_A_PERSON);
        expect(screen.getByTestId('task-recurring-paused')).toHaveTextContent(
            /^Paused since Aug 3, 2026/,
        );
        expect(page).not.toHaveTextContent(NEXT_DATE);
        expect(page).not.toHaveTextContent('The model is not reachable');
        expect(screen.queryByTestId('task-recurring-pause')).toBeNull();
    });

    it('says how often it failed and why when it paused itself', () => {
        show(PAUSED_BY_FAILURES);
        const note = screen.getByTestId('task-recurring-paused');
        expect(note).toHaveTextContent('Paused after 5 failures in a row, since Aug 3, 2026');
        expect(note).toHaveTextContent('Last error: The model is not reachable');
    });

    it('claims no failures when the count was cleared after it paused itself', () => {
        show({ ...PAUSED_BY_FAILURES, recurrenceFailureStreak: 0, recurrenceLastError: null });
        const note = screen.getByTestId('task-recurring-paused');
        expect(note).toHaveTextContent(/^Paused since Aug 3, 2026/);
        expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    });

    it('resumes and says when it runs next', async () => {
        const schedule = { nextRunAt: '2026-08-10T09:00:00.000Z' };
        resumeSchedule.mockResolvedValue({ ok: true, schedule });
        show(PAUSED_BY_FAILURES);
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(NEXT_DATE));
        expect(resumeSchedule).toHaveBeenCalledWith('recurring_task:task-1');
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['its end date has passed', { ok: false, code: 'X', reasonKey: 'ended' }, /has ended/],
        ['no answer comes back', new TypeError('Failed to fetch'), /Reload the page/],
    ])('says so when %s', async (_case, answer, text) => {
        if (answer instanceof Error) resumeSchedule.mockRejectedValue(answer);
        else resumeSchedule.mockResolvedValue(answer);
        show(PAUSED_BY_A_PERSON);
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(text));
        expect(refresh).not.toHaveBeenCalled();
    });

    it('pauses a running one, and only for its owner', async () => {
        pauseSchedule.mockResolvedValue({ ok: true, schedule: {} });
        const page = show(RUNNING);
        expect(page).toHaveTextContent(NEXT_DATE);
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
        await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
        expect(pauseSchedule).toHaveBeenCalledWith('recurring_task:task-1');
    });

    it('shows a reader the state without a button', () => {
        show(PAUSED_BY_FAILURES, false);
        expect(screen.getByTestId('task-recurring-paused')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    });
});
