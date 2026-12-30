import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { WorkScheduleCadence, WorkScheduleStatus } from '@/lib/api/enums';
import type { WorkScheduleDto } from '@/lib/api/types-only';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
import { lostConnection } from '@/lib/__tests__/lost-connection';
import { WorkScheduleCard } from './WorkScheduleCard';

const { updateWorkSchedule, toast } = vi.hoisted(() => ({
    updateWorkSchedule: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('@/app/actions/dashboard/work-schedule', () => ({
    runWorkSchedule: vi.fn(),
    updateWorkSchedule,
}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ workId: 'work-1', work: { id: 'work-1' } }),
}));

const SCHEDULE = {
    status: WorkScheduleStatus.ACTIVE,
    cadence: WorkScheduleCadence.MONTHLY,
    featureEnabled: true,
    canEnable: true,
    failureCount: 0,
    maxFailureBeforePause: 3,
} as WorkScheduleDto;

const text = (key: string) => rawText('de', `dashboard.workDetail.schedule.card.${key}`);
const button = (key: string) => screen.getByRole('button', { name: text(`actions.${key}`) });

function typeFailures(typed: string, schedule = SCHEDULE) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkScheduleCard schedule={schedule} />
        </NextIntlClientProvider>,
    );
    const field = screen.getByDisplayValue('3');
    fireEvent.change(field, { target: { value: typed } });
    fireEvent.blur(field);
    return field;
}

describe('WorkScheduleCard, the failures before a pause', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        updateWorkSchedule.mockResolvedValue({ success: true });
    });

    it.each([
        ['7', '7', 7],
        ['25', '10', 10],
        ['0', '1', 1],
    ])('takes "%s" as "%s"', async (typed, shown, maxFailureBeforePause) => {
        expect(typeFailures(typed)).toHaveDisplayValue(shown);
        expect(screen.getByText(`0/${shown}`)).toBeInTheDocument();
        fireEvent.click(button('save'));

        await waitFor(() =>
            expect(updateWorkSchedule).toHaveBeenCalledWith(
                'work-1',
                expect.objectContaining({ maxFailureBeforePause }),
            ),
        );
    });

    it.each(['1,5', ''])('saves nothing while the field holds "%s"', (typed) => {
        expect(typeFailures(typed)).toHaveDisplayValue(typed);
        expect(screen.getByText('0/3')).toBeInTheDocument();
        fireEvent.click(button('save'));

        expect(toast.error).toHaveBeenCalledTimes(1);
        expect(updateWorkSchedule).not.toHaveBeenCalled();
    });

    it.each(['1,5', ''])('stops with the saved limit while the field holds "%s"', async (typed) => {
        typeFailures(typed);
        fireEvent.click(screen.getByTitle(text('actions.stopAutomation')));

        await waitFor(() =>
            expect(updateWorkSchedule).toHaveBeenCalledWith(
                'work-1',
                expect.objectContaining({ enable: false, maxFailureBeforePause: 3 }),
            ),
        );
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('says a start without an answer may have started, and never asks to try again', async () => {
        updateWorkSchedule.mockRejectedValue(lostConnection());
        typeFailures('4', { ...SCHEDULE, status: WorkScheduleStatus.DISABLED });
        fireEvent.click(screen.getByTitle(text('actions.startAutomation')));

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                rawText('de', 'api.errors.noAnswerToChange'),
                expect.objectContaining({
                    description: rawText('de', 'common.lostStart.mayHaveStarted'),
                }),
            ),
        );
        expect(screen.getByDisplayValue('4')).toBeInTheDocument();
    });

    it('does not start while the field holds no whole number', () => {
        typeFailures('1,5', { ...SCHEDULE, status: WorkScheduleStatus.DISABLED });
        fireEvent.click(screen.getByTitle(text('actions.startAutomation')));

        expect(toast.error).toHaveBeenCalledTimes(1);
        expect(updateWorkSchedule).not.toHaveBeenCalled();
    });
});
