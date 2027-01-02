import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FleetCostCeilingView } from '@/lib/api/fleet';

/** The Fleet-wide cost ceiling on a German page, where `1.234` can be a thousand or a little over one. */

const actions = vi.hoisted(() => ({
    getFleetCostCeilingAction: vi.fn(),
    setFleetCostCeilingAction: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'de',
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/app/actions/settings/fleet', () => actions);

import { FleetCostCeiling } from './FleetCostCeiling';

function view(dailyCeilingCents: number | null): FleetCostCeilingView {
    return {
        dailyCeilingCents,
        effectiveDailyCeilingCents: dailyCeilingCents,
        source: dailyCeilingCents === null ? 'none' : 'owner',
        day: '2026-12-23',
        todaySpendCents: 0,
        trippedOn: null,
    } as FleetCostCeilingView;
}

async function saveTyped(value: string) {
    const user = userEvent.setup();
    render(<FleetCostCeiling />);
    const input = screen.getByTestId('fleet-cost-ceiling-input');
    await vi.waitFor(() => expect(input).toBeEnabled());
    await user.type(input, value);
    await user.click(screen.getByTestId('fleet-cost-ceiling-save'));
    return { user, input };
}

beforeEach(() => {
    vi.clearAllMocks();
    actions.getFleetCostCeilingAction.mockResolvedValue({ success: true, data: view(null) });
    actions.setFleetCostCeilingAction.mockImplementation(async (cents: number | null) => ({
        success: true,
        data: view(cents),
    }));
});

describe('FleetCostCeiling', () => {
    it('asks which amount 1.234 is and saves the one that is clicked', async () => {
        const { user, input } = await saveTyped('1.234');
        expect(actions.setFleetCostCeilingAction).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('whichAmount');

        await user.click(screen.getByRole('button', { name: '1.234,00\u00a0$' }));
        expect(actions.setFleetCostCeilingAction).toHaveBeenCalledExactlyOnceWith(123_400);
        await vi.waitFor(() => expect(input).toHaveValue('1234,00'));
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows the stored ceiling with the decimal sign of the page', async () => {
        actions.getFleetCostCeilingAction.mockResolvedValue({ success: true, data: view(1250) });
        render(<FleetCostCeiling />);
        const input = screen.getByTestId('fleet-cost-ceiling-input');
        await vi.waitFor(() => expect(input).toHaveValue('12,50'));
    });

    it('takes the question back when the amount is typed again', async () => {
        const { user, input } = await saveTyped('1.234');
        await user.type(input, ',50');
        expect(screen.queryByRole('alert')).toBeNull();

        await user.click(screen.getByTestId('fleet-cost-ceiling-save'));
        expect(actions.setFleetCostCeilingAction).toHaveBeenCalledExactlyOnceWith(123_450);
    });
});
