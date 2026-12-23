import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { SeatsState } from '@/lib/api/billing.shared';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: toastError } }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/billing', () => ({ updateSeatsAction: vi.fn() }));

import { BillingSettings } from './BillingSettings';

const SEATS: SeatsState = {
    included: 1000,
    purchased: 500,
    allowance: 1500,
    members: 1100,
    agents: 100,
    used: 1200,
    available: 300,
    seatPriceCents: 900,
    purchasable: true,
};

function renderSeats(locale: string) {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <BillingSettings
                paymentsEnabled
                initialPlan={null}
                initialPlans={null}
                initialBalance={null}
                initialLedger={null}
                initialOverview={null}
                initialInvoices={null}
                initialSeats={SEATS}
            />
        </NextIntlClientProvider>,
    );
}

describe('the numbers of the billing page', () => {
    it.each([
        ['en', '1,200', '1,500'],
        ['de', '1.200', '1.500'],
    ])('are grouped the way %s does it', (locale, used, allowance) => {
        renderSeats(locale);

        const usage = screen.getByTestId('billing-seats-usage');
        expect(usage).toHaveTextContent(used);
        expect(usage).toHaveTextContent(allowance);
    });

    it.each([
        ['en', '$9.00'],
        ['de', '9,00 $'],
    ])('write the price of a seat the way %s does it', (locale, price) => {
        const { container } = renderSeats(locale);
        expect(container).toHaveTextContent(price);
    });

    it('are grouped the same way in a message', async () => {
        renderSeats('de');

        fireEvent.change(screen.getByTestId('billing-seats-input'), { target: { value: '15000' } });
        fireEvent.click(screen.getByTestId('billing-seats-save'));

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith(
                'Sie können höchstens 10.000 Plätze festlegen.',
            );
        });
    });
});
