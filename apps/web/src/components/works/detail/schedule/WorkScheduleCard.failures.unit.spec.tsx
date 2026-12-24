import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { WorkScheduleCadence, WorkScheduleStatus } from '@/lib/api/enums';
import type { WorkScheduleDto } from '@/lib/api/types-only';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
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

function typeFailures(typed: string) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkScheduleCard schedule={SCHEDULE} />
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

    it.each(['1,5', ''])('changes nothing while the field holds "%s"', (typed) => {
        expect(typeFailures(typed)).toHaveDisplayValue(typed);
        expect(screen.getByText('0/3')).toBeInTheDocument();
        fireEvent.click(button('save'));
        fireEvent.click(screen.getByTitle(text('actions.stopAutomation')));

        expect(toast.error).toHaveBeenCalledTimes(2);
        expect(updateWorkSchedule).not.toHaveBeenCalled();
    });
});
