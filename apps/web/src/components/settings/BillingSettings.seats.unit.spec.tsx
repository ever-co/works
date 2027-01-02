import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SeatsState } from '@/lib/api/billing.shared';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key}:${JSON.stringify(vars)}` : key,
    useLocale: () => 'en',
}));
const { toastSuccess, toastError, updateSeats } = vi.hoisted(() => ({
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    updateSeats: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/app/actions/dashboard/billing', () => ({
    cancelSubscriptionAction: vi.fn(),
    changePlanAction: vi.fn(),
    openBillingPortalAction: vi.fn(),
    resumeSubscriptionAction: vi.fn(),
    startCreditCheckoutAction: vi.fn(),
    startPlanCheckoutAction: vi.fn(),
    updateAutoRechargeAction: vi.fn(),
    updatePaygAction: vi.fn(),
    updateSeatsAction: (seats: number) => updateSeats(seats),
}));

import { BillingSettings } from './BillingSettings';

const seats: SeatsState = {
    included: 5,
    purchased: 0,
    allowance: 5,
    members: 2,
    agents: 1,
    used: 3,
    available: 2,
    seatPriceCents: 900,
    purchasable: true,
};

function renderSeats(shown: SeatsState = seats) {
    render(
        <BillingSettings
            paymentsEnabled
            initialPlan={null}
            initialPlans={null}
            initialBalance={null}
            initialLedger={null}
            initialOverview={null}
            initialInvoices={null}
            initialSeats={shown}
        />,
    );
}

/**
 * Review of #3172 — the seats input's `max` bounds only its spinner (it is in
 * no form), so a typed 15000 reached the API and came back as a generic 400.
 */
describe('BillingSettings — seats above the API cap', () => {
    beforeEach(() => {
        updateSeats.mockReset();
        toastSuccess.mockReset();
        toastError.mockReset();
    });

    it('refuses more than 10,000 seats with its own message and calls no API', async () => {
        renderSeats();
        fireEvent.change(screen.getByTestId('billing-seats-input'), {
            target: { value: '15000' },
        });
        fireEvent.click(screen.getByTestId('billing-seats-save'));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith('seats.tooMany:{"max":"10,000"}'),
        );
        expect(updateSeats).not.toHaveBeenCalled();
    });

    it('still saves 10,000 exactly', async () => {
        updateSeats.mockResolvedValue({ success: true, seats: { ...seats, allowance: 10_000 } });
        renderSeats();
        fireEvent.change(screen.getByTestId('billing-seats-input'), {
            target: { value: '10000' },
        });
        fireEvent.click(screen.getByTestId('billing-seats-save'));

        await waitFor(() => expect(updateSeats).toHaveBeenCalledWith(10_000));
        expect(toastError).not.toHaveBeenCalled();
    });
});

describe('BillingSettings — one organization on the Unlimited plan', () => {
    const noLimit: SeatsState = {
        ...seats,
        included: 50,
        allowance: null,
        available: null,
        unlimitedForOneOrganization: true,
        members: 60,
        agents: 5,
        used: 65,
    };

    beforeEach(() => {
        updateSeats.mockReset();
        toastSuccess.mockReset();
        toastError.mockReset();
    });

    it('says there is no limit, explains the second organization and sells no seats', () => {
        renderSeats(noLimit);

        expect(screen.getByTestId('billing-seats-usage').textContent).toBe(
            'seats.unlimited:{"used":"65"}',
        );
        expect(screen.getByTestId('billing-seats-one-organization').textContent).toBe(
            'seats.oneOrganization:{"included":"50"}',
        );
        expect(screen.queryByTestId('billing-seats-input')).toBeNull();
        expect(screen.queryByText('seats.notManageable')).toBeNull();
    });

    it('lets the owner release seats bought earlier, below the seats in use', async () => {
        updateSeats.mockResolvedValue({ success: true, seats: noLimit });
        renderSeats({ ...noLimit, purchased: 20 });

        expect(screen.getByTestId('billing-seats-one-organization').textContent).toContain(
            'seats.releaseAdded:{"purchased":"20","included":"50"}',
        );
        const input = screen.getByTestId('billing-seats-input') as HTMLInputElement;
        expect(input.value).toBe('70');

        fireEvent.change(input, { target: { value: '50' } });
        fireEvent.click(screen.getByTestId('billing-seats-save'));

        await waitFor(() => expect(updateSeats).toHaveBeenCalledWith(50));
        await waitFor(() => expect(screen.queryByTestId('billing-seats-input')).toBeNull());
    });
});

describe('BillingSettings — an installation without a seat limit', () => {
    const fortyMembers: SeatsState = {
        ...seats,
        included: null,
        allowance: null,
        members: 38,
        agents: 2,
        used: 40,
        available: null,
        purchasable: false,
    };

    it('shows how many seats are in use, and nothing to compare them with or to pay for', () => {
        renderSeats(fortyMembers);

        const section = screen.getByTestId('billing-seats');
        expect(screen.getByTestId('billing-seats-usage').textContent).toBe(
            'seats.unlimited:{"used":"40"}',
        );
        expect(section.textContent).toContain('seats.breakdown:{"members":"38","agents":"2"}');
        expect(section.textContent).not.toMatch(
            /seats\.(usage|included|price|notManageable|totalLabel)/,
        );
    });

    it('still says when the seats of a limited plan can be changed', () => {
        renderSeats({ ...seats, purchasable: false });

        expect(screen.getByTestId('billing-seats').textContent).toContain('seats.notManageable');
    });
});
