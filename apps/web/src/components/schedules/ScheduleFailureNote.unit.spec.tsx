import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string, values?: Record<string, unknown>) =>
        values ? `${ns}.${key}(${JSON.stringify(values)})` : `${ns}.${key}`,
}));
// `Button` pulls in the locale-aware Link.
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/dashboard/schedules', () => ({ resumeSchedule: vi.fn() }));

import { toast } from 'sonner';
import { ScheduleFailureNote } from './ScheduleFailureNote';
import { resumeSchedule } from '@/app/actions/dashboard/schedules';
import type { ScheduleEntry, ScheduleFailures } from '@/lib/api/schedules';

const T = 'dashboard.schedules';
const ERROR = 'The model account was refused: wrong password';

function schedule(
    failures: Partial<ScheduleFailures> | null,
    over: Partial<ScheduleEntry> = {},
): ScheduleEntry {
    return {
        id: 'recurring_task:task-1',
        sourceType: 'recurring_task',
        ownerType: 'task',
        ownerId: 'task-1',
        ownerName: 'Hourly price check',
        ownerLink: '/tasks/task-1',
        cadenceRaw: '0 * * * *',
        cadenceHuman: 'Every hour',
        nextRunAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        status: 'active',
        enabled: true,
        failures: failures && {
            streak: 1,
            lastError: ERROR,
            autoPausedAt: null,
            pausesAfter: 5,
            ...failures,
        },
        ...over,
    };
}

const paused = () =>
    schedule(
        { streak: 5, autoPausedAt: '2027-01-02T10:00:00.000Z' },
        {
            status: 'paused',
            enabled: false,
            controls: {
                runNow: true,
                pause: false,
                resume: true,
                edit: true,
                duplicate: false,
                reassign: false,
                pauseNeedsAcknowledgement: false,
                disabledReasons: {},
            },
        },
    );

describe('ScheduleFailureNote', () => {
    beforeEach(() => vi.clearAllMocks());

    it('shows nothing for a schedule that works or failed only once', () => {
        const { rerender } = render(<ScheduleFailureNote schedule={schedule(null)} />);
        rerender(<ScheduleFailureNote schedule={schedule({ streak: 1 })} />);
        expect(screen.queryByTestId('schedule-failure-note')).toBeNull();
    });

    it('counts the failures in a row, shows the last error and says when it will pause', () => {
        render(<ScheduleFailureNote schedule={schedule({ streak: 3 })} />);
        const note = screen.getByTestId('schedule-failure-note').textContent;
        expect(note).toContain(`${T}.failures.inARow({"count":3})`);
        expect(note).toContain(ERROR);
        expect(note).toContain(`${T}.failures.willPause({"count":5})`);
        expect(screen.queryByTestId('schedule-failure-resume')).toBeNull();
    });

    it('resumes a paused schedule with one click and hands the fresh row back', async () => {
        const fresh = schedule(null);
        vi.mocked(resumeSchedule).mockResolvedValue({ ok: true, schedule: fresh });
        const onChanged = vi.fn();
        render(<ScheduleFailureNote schedule={paused()} onChanged={onChanged} />);
        expect(screen.getByTestId('schedule-failure-note').textContent).toContain(
            `${T}.failures.pausedAfter({"count":5})`,
        );

        fireEvent.click(screen.getByTestId('schedule-failure-resume'));
        await waitFor(() => expect(onChanged).toHaveBeenCalledWith(fresh));
        expect(resumeSchedule).toHaveBeenCalledWith('recurring_task:task-1');
    });

    it('keeps the row and says so when the connection drops during a resume', async () => {
        vi.mocked(resumeSchedule).mockRejectedValue(new TypeError('Failed to fetch'));
        const onChanged = vi.fn();
        render(<ScheduleFailureNote schedule={paused()} onChanged={onChanged} />);

        fireEvent.click(screen.getByTestId('schedule-failure-resume'));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(`${T}.noAnswer`));
        expect(screen.getByTestId('schedule-failure-note')).toBeTruthy();
        expect(onChanged).not.toHaveBeenCalled();
    });
});
