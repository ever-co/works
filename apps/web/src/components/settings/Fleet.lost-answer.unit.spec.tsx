import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer, press, type } from '@/lib/__tests__/lost-connection';

const fleet = vi.hoisted(() => ({
    getFleetCostCeilingAction: vi.fn(),
    setFleetCostCeilingAction: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/settings/fleet', () => fleet);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast }));

import { FleetCostCeiling } from './FleetCostCeiling';

const texts = messages.dashboard.settings.fleet.costCeiling;

afterEach(cleanup);

it('keeps the typed daily ceiling when no answer came', async () => {
    const data = {
        dailyCeilingCents: null,
        effectiveDailyCeilingCents: null,
        source: 'none',
        trippedOn: null,
        todaySpendCents: 0,
        day: '2026-12-28',
    };
    fleet.getFleetCostCeilingAction.mockResolvedValue({ success: true, data });
    fleet.setFleetCostCeilingAction.mockRejectedValue(lostConnection());
    renderInEnglish(<FleetCostCeiling />);
    await screen.findByTestId('fleet-cost-ceiling-summary');
    const field = screen.getByTestId<HTMLInputElement>('fleet-cost-ceiling-input');

    type(field, '12.50');
    press(texts.save);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(noAnswer));
    expect(field.value).toBe('12.50');
});
