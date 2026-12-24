import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkScheduleStatus } from '@/lib/api/enums';
import type { WorkScheduleDto } from '@/lib/api/types-only';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { WorkScheduleCard } from './WorkScheduleCard';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/dashboard/work-schedule', () => ({
    runWorkSchedule: vi.fn(),
    updateWorkSchedule: vi.fn(),
}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('../WorkDetailContext', () => ({ useWorkDetail: () => ({ work: { id: 'work-1' } }) }));

afterEach(cleanup);

/**
 * A grid without columns of its own grows with the longest choice of a select. On a phone the
 * fields were wider than the page in German and French.
 */
it('keeps the fields as narrow as the page', () => {
    const schedule = {
        status: WorkScheduleStatus.ACTIVE,
        cadence: null,
        featureEnabled: true,
        canEnable: true,
    } as WorkScheduleDto;
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkScheduleCard schedule={schedule} />
        </NextIntlClientProvider>,
    );

    const fields = screen.getByText('Fehlergrenze').closest('.grid');

    expect(fields).toHaveClass('grid-cols-1');
});
