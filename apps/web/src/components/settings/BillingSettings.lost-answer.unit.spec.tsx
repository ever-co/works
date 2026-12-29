import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswerToChange, type } from '@/lib/__tests__/lost-connection';

const billing = vi.hoisted(() => ({ updateSeatsAction: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/billing', () => billing);

import { BillingSettings } from './BillingSettings';

const SEATS = {
    included: 10,
    purchased: 5,
    allowance: 15,
    members: 10,
    agents: 2,
    used: 12,
    available: 3,
    seatPriceCents: 900,
    purchasable: true,
};

afterEach(cleanup);

it('asks to check the seats before a second try when no answer came', async () => {
    billing.updateSeatsAction.mockRejectedValue(lostConnection());
    renderInEnglish(
        <BillingSettings
            paymentsEnabled
            initialPlan={null}
            initialPlans={null}
            initialBalance={null}
            initialLedger={null}
            initialOverview={null}
            initialInvoices={null}
            initialSeats={SEATS}
        />,
    );
    const field = screen.getByTestId<HTMLInputElement>('billing-seats-input');

    type(field, '18');
    screen.getByTestId('billing-seats-save').click();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(noAnswerToChange));
    expect(field.value).toBe('18');
});
