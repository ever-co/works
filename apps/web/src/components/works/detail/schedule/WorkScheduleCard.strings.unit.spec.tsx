import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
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

function renderInGerman(blocked: Partial<WorkScheduleDto>) {
    const schedule = {
        status: WorkScheduleStatus.DISABLED,
        cadence: null,
        featureEnabled: true,
        canEnable: false,
        ...blocked,
    } as WorkScheduleDto;

    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <WorkScheduleCard schedule={schedule} />
        </NextIntlClientProvider>,
    );
}

describe('WorkScheduleCard reasons', () => {
    afterEach(cleanup);

    it('says in the language of the page that scheduled updates are switched off', () => {
        renderInGerman({
            featureEnabled: false,
            blockingCode: 'SCHEDULED_UPDATES_DISABLED',
            blockingReason: 'Scheduled updates are currently disabled.',
        });

        expect(screen.getByText('Geplante Updates sind derzeit deaktiviert.')).toBeInTheDocument();
    });

    it('says in the language of the page that the first setup is missing', () => {
        renderInGerman({
            blockingCode: 'INITIAL_WORK_SETUP_REQUIRED',
            blockingReason: 'Complete an initial work setup before enabling scheduled updates.',
        });

        expect(screen.getByText(/^Schließen Sie zuerst die Ersteinrichtung/)).toBeInTheDocument();
    });

    it('shows a reason without a text of its own as the API words it', () => {
        renderInGerman({
            blockingCode: 'SOURCE_SYNC_UNSUPPORTED',
            blockingReason: 'This source cannot be synced.',
        });

        expect(screen.getByText('This source cannot be synced.')).toBeInTheDocument();
    });
});
