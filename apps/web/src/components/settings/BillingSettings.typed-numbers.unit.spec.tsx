import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingOverview, SeatsState } from '@/lib/api/billing.shared';
import type { SubscriptionPlanList, SubscriptionPlanListItem } from '@/lib/api/credits.shared';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const actions = vi.hoisted(() => ({
    updateSeatsAction: vi.fn(),
    updateAutoRechargeAction: vi.fn(),
    updatePaygAction: vi.fn(),
    startPlanCheckoutAction: vi.fn(),
}));
const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: toastError, info: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/billing', () => actions);

import { BillingSettings } from './BillingSettings';

const SEATS: SeatsState = {
    included: 15,
    purchased: 5,
    allowance: 20,
    members: 10,
    agents: 2,
    used: 12,
    available: 8,
    seatPriceCents: 900,
    purchasable: true,
};

const PAYG = {
    available: true,
    enabled: true,
    subscriptionStatus: 'active',
    pastDue: false,
    monthlyCapCredits: 5000,
    defaultMonthlyCapCredits: 5000,
    minMonthlyCapCredits: 500,
    maxMonthlyCapCredits: 1_000_000,
    cycleUsedCredits: 0,
    cycleEstimateCents: 0,
    periodStart: null,
    periodEnd: null,
    tiers: [{ upTo: null, centsPerCredit: 1 }],
    invoiceThresholdCents: 10_000,
};

const OVERVIEW = {
    status: 'success',
    providerConfigured: true,
    providerId: 'demo',
    currency: 'usd',
    packs: [{ id: 'small', priceCents: 1000, credits: 1000, currency: 'usd', label: 'Small' }],
    balanceCredits: 100,
    paymentMethod: { brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
    autoRecharge: { enabled: true, thresholdCredits: 200, packId: 'small', failureCount: 0 },
    payg: PAYG,
} as unknown as BillingOverview;

const PRO = {
    code: 'pro',
    name: 'Pro',
    maxWorks: 10,
    allowedCadences: [],
    monthlyPrice: '40',
    annualPrice: null,
    seatsIncluded: 15,
    seatMonthlyPrice: '9',
    overagePricePerRun: '0',
    currency: 'usd',
    isCurrent: false,
    dailyFreeCredits: 0,
} as unknown as SubscriptionPlanListItem;

const PLANS = {
    status: 'success',
    enabled: true,
    currentPlanCode: 'free',
    plans: [PRO],
} as unknown as SubscriptionPlanList;

function renderPage(locale = 'de') {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <BillingSettings
                paymentsEnabled
                initialPlan={null}
                initialPlans={PLANS}
                initialBalance={null}
                initialLedger={null}
                initialOverview={OVERVIEW}
                initialInvoices={null}
                initialSeats={SEATS}
            />
        </NextIntlClientProvider>,
    );
}

const field = (testId: string) => screen.getByTestId<HTMLInputElement>(testId);

function type(testId: string, text: string): void {
    fireEvent.change(field(testId), { target: { value: text } });
}

const press = (testId: string) => fireEvent.click(screen.getByTestId(testId));

const NO_WHOLE_NUMBER = ['1,5', '12 Plätze', '-'];

const FIELDS = [
    {
        name: 'the seats',
        input: 'billing-seats-input',
        save: 'billing-seats-save',
        action: actions.updateSeatsAction,
        sent: (number: number) => [number],
        refused: [...NO_WHOLE_NUMBER, ''],
    },
    {
        name: 'the auto-recharge threshold',
        input: 'billing-auto-recharge-threshold',
        save: 'billing-auto-recharge-save',
        action: actions.updateAutoRechargeAction,
        sent: (number: number) => [{ enabled: true, thresholdCredits: number, packId: 'small' }],
        refused: [...NO_WHOLE_NUMBER, ''],
    },
    {
        name: 'the monthly cap',
        input: 'billing-payg-cap',
        save: 'billing-payg-save',
        action: actions.updatePaygAction,
        sent: (number: number) => [{ enabled: true, monthlyCapCredits: number }],
        refused: [...NO_WHOLE_NUMBER, ''],
    },
    {
        name: 'the seats of a new plan',
        input: 'billing-plan-seats-input-pro',
        save: 'billing-plan-upgrade-pro',
        action: actions.startPlanCheckoutAction,
        sent: (number: number) => ['pro', { seats: number }],
        refused: NO_WHOLE_NUMBER,
    },
];

describe.each(FIELDS)('$name', ({ input, save, action, sent, refused }) => {
    beforeEach(() => {
        vi.clearAllMocks();
        for (const answer of Object.values(actions)) {
            answer.mockResolvedValue({ success: false, error: 'demo' });
        }
    });

    it.each([
        ['de', '1.200'],
        ['de', '1200'],
        ['en', '1,200'],
        ['fr', '1 200'],
    ])('are 1200 on a %s page when %s is typed', async (locale, text) => {
        renderPage(locale);
        type(input, text);
        press(save);
        await waitFor(() => expect(action).toHaveBeenCalledWith(...sent(1200)));
        expect(field(input).value.replace(/\D/g, '')).toBe('1200');
    });

    it.each(refused)('stay as typed and send nothing for "%s"', async (text) => {
        renderPage();
        type(input, text);
        press(save);
        await waitFor(() => expect(toastError).toHaveBeenCalled());
        expect(field(input)).toHaveValue(text);
        expect(action).not.toHaveBeenCalled();
    });

    it('stay as typed, with a message, when the connection is lost', async () => {
        action.mockRejectedValue(new TypeError('Failed to fetch'));
        renderPage('en');
        type(input, '30');
        press(save);
        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(
                expect.stringContaining('The server did not answer.'),
            ),
        );
        expect(field(input)).toHaveValue('30');
        await waitFor(() => expect(screen.getByTestId(save)).toBeEnabled());
    });
});

describe('an empty field for the seats of a new plan', () => {
    it('buys the seats the plan includes', async () => {
        vi.clearAllMocks();
        actions.startPlanCheckoutAction.mockResolvedValue({ success: false, error: 'demo' });
        renderPage();
        type('billing-plan-seats-input-pro', '20');
        type('billing-plan-seats-input-pro', '');
        press('billing-plan-upgrade-pro');
        await waitFor(() =>
            expect(actions.startPlanCheckoutAction).toHaveBeenCalledWith('pro', {}),
        );
    });
});

describe('an auto-recharge threshold above the limit of the API', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        actions.updateAutoRechargeAction.mockResolvedValue({ success: false, error: 'demo' });
        renderPage();
        type('billing-auto-recharge-threshold', '2.000.000');
        fireEvent.blur(field('billing-auto-recharge-threshold'));
    });

    it('becomes the limit in the field, next to the sentence that names it', () => {
        expect(field('billing-auto-recharge-threshold')).toHaveValue('1000000');
        const card = within(screen.getByTestId('billing-auto-recharge'));
        expect(card.getByText('Zwischen 0 und 1.000.000 Credits')).toBeInTheDocument();
    });

    it('does not keep the auto-recharge from being turned off', async () => {
        press('billing-auto-recharge-toggle');
        press('billing-auto-recharge-save');
        const sent = { enabled: false, thresholdCredits: 1_000_000, packId: 'small' };
        await waitFor(() => expect(actions.updateAutoRechargeAction).toHaveBeenCalledWith(sent));
    });
});

describe('a field that is switched off', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        for (const answer of Object.values(actions)) {
            answer.mockResolvedValue({ success: false, error: 'demo' });
        }
    });

    it('does not keep the auto-recharge from being turned off', async () => {
        renderPage();
        type('billing-auto-recharge-threshold', '1,5');
        press('billing-auto-recharge-toggle');
        press('billing-auto-recharge-save');
        await waitFor(() => expect(actions.updateAutoRechargeAction).toHaveBeenCalled());
        expect(actions.updateAutoRechargeAction.mock.calls[0][0].enabled).toBe(false);
    });

    it('does not keep pay-as-you-go from being turned off', async () => {
        renderPage();
        type('billing-payg-cap', '1,5');
        press('billing-payg-toggle');
        press('billing-payg-save');
        await waitFor(() =>
            expect(actions.updatePaygAction).toHaveBeenCalledWith({ enabled: false }),
        );
    });
});
