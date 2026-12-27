import type { FleetNodeView } from '@ever-works/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const client = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/app/actions/fleet-checkouts', () => ({ listNodeCheckoutsAction: vi.fn() }));
vi.mock('./schedules.client', () => ({ schedulesClient: client }));

import { NewNodeScheduleDialog } from './NewNodeScheduleDialog';

const NODE = {
    id: 'node-1',
    name: 'Studio PC',
    kind: 'node',
    timeZone: 'UTC',
} as unknown as FleetNodeView;

function repeatEvery(minutes: string) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <NewNodeScheduleDialog
                node={NODE}
                nodes={[NODE]}
                mode="create"
                prefill={{ command: 'backup.sh' }}
                onSaved={vi.fn()}
                onClose={vi.fn()}
            />
        </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByTestId('fleet-schedule-name'), { target: { value: 'Backup' } });
    fireEvent.change(screen.getByTestId('fleet-schedule-form'), { target: { value: 'every' } });
    const field = screen.getByTestId('fleet-schedule-minutes');
    expect(field).toHaveDisplayValue('30');
    fireEvent.change(field, { target: { value: minutes } });
    return field;
}

describe('NewNodeScheduleDialog, every N minutes on a German page', () => {
    beforeEach(() => {
        client.create.mockReset();
        client.create.mockResolvedValue({ ok: false, error: { code: 'offline', details: {} } });
    });

    it('sends the minutes that are typed', async () => {
        repeatEvery('15');
        fireEvent.click(screen.getByTestId('fleet-schedule-save'));

        const cadence = { kind: 'interval', expr: '15', timezone: 'node' };
        await waitFor(() =>
            expect(client.create).toHaveBeenCalledWith(expect.objectContaining({ cadence })),
        );
    });

    it.each(['1,5', '', '75'])('leaves "%s" in the field and saves nothing', (typed) => {
        expect(repeatEvery(typed)).toHaveDisplayValue(typed);

        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByTestId('fleet-schedule-save')).toBeDisabled();
    });
});
