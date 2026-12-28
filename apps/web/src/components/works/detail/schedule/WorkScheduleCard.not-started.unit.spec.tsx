import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { WorkScheduleCadence, WorkScheduleStatus } from '@/lib/api/enums';
import type { WorkScheduleDto } from '@/lib/api/types-only';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
import { WorkScheduleCard } from './WorkScheduleCard';

const { runWorkSchedule, updateWorkSchedule, toast, router } = vi.hoisted(() => ({
    runWorkSchedule: vi.fn(),
    updateWorkSchedule: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
    router: { refresh: vi.fn(), push: vi.fn() },
}));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => router }));
vi.mock('@/app/actions/dashboard/work-schedule', () => ({ runWorkSchedule, updateWorkSchedule }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ workId: 'work-1', work: { id: 'work-1' } }),
}));

const ACTIVE = {
    status: WorkScheduleStatus.ACTIVE,
    cadence: WorkScheduleCadence.MONTHLY,
    featureEnabled: true,
    canEnable: true,
    failureCount: 0,
    maxFailureBeforePause: 3,
} as WorkScheduleDto;

const text = (key: string) => rawText('de', `dashboard.workDetail.schedule.card.${key}`);
const click = (key: string) => fireEvent.click(screen.getByRole('button', { name: text(key) }));

function renderCard(schedule = ACTIVE) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkScheduleCard schedule={schedule} />
        </NextIntlClientProvider>,
    );
}

describe('WorkScheduleCard, an update that does not start', () => {
    beforeEach(() => vi.clearAllMocks());

    it('shows the reason and stays on the page', async () => {
        const notStarted = { reason: 'plan', text: 'Nicht gestartet' };
        runWorkSchedule.mockResolvedValue({ success: false, error: notStarted.text, notStarted });
        renderCard();
        click('actions.runNow');

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nicht gestartet'));
        expect(toast.success).not.toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
        expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    it('does not open the generator when only the automation went on', async () => {
        const notStarted = { reason: 'work_paused', text: 'Nicht gestartet' };
        updateWorkSchedule.mockResolvedValue({ success: true, notStarted });
        renderCard({ ...ACTIVE, status: WorkScheduleStatus.PAUSED });
        fireEvent.click(screen.getByTitle(text('actions.startAutomation')));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nicht gestartet'));
        expect(toast.success).toHaveBeenCalledWith(text('success.started'));
        expect(router.push).not.toHaveBeenCalled();
    });

    it('starts it again on the next press when the plan switched it off at once', async () => {
        const notStarted = { reason: 'plan', text: 'Nicht gestartet' };
        updateWorkSchedule.mockResolvedValue({ success: true, notStarted });
        renderCard({ ...ACTIVE, status: WorkScheduleStatus.PAUSED });
        fireEvent.click(screen.getByTitle(text('actions.startAutomation')));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nicht gestartet'));
        expect(toast.success).not.toHaveBeenCalled();

        const start = await screen.findByTitle(text('actions.startAutomation'));
        await waitFor(() => expect(start).toBeEnabled());
        fireEvent.click(start);
        await waitFor(() => expect(updateWorkSchedule).toHaveBeenCalledTimes(2));
        expect(updateWorkSchedule.mock.calls[1][1]).toMatchObject({ enable: true });
    });

    it('keeps the typed limit when the connection drops while saving', async () => {
        updateWorkSchedule.mockRejectedValue(new TypeError('Failed to fetch'));
        renderCard();
        const field = screen.getByDisplayValue('3');
        fireEvent.change(field, { target: { value: '7' } });
        fireEvent.blur(field);
        click('actions.save');

        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        expect(field).toHaveDisplayValue('7');
    });
});
