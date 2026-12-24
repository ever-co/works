import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rawText } from '@/lib/__tests__/locale-messages';

const { changePlan, billing, page } = vi.hoisted(() => ({
    changePlan: vi.fn(),
    billing: {
        startCreditCheckout: vi.fn(),
        startPlanCheckout: vi.fn(),
        updateAutoRecharge: vi.fn(),
        updatePayg: vi.fn(),
        setSeats: vi.fn(),
        cancelSubscription: vi.fn(),
        resumeSubscription: vi.fn(),
        billingPortal: vi.fn(),
        startPaymentMethodSetup: vi.fn(),
        setDefaultPaymentMethod: vi.fn(),
        removePaymentMethod: vi.fn(),
    },
    page: { locale: 'en' },
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: page.locale,
                messages: localeMessages(page.locale),
                namespace: namespace as 'dashboard.settings.billing',
            }),
    };
});
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'u-1' })) }));
vi.mock('@/lib/api/server-api', () => {
    class ApiResponseError extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
            readonly code?: string,
            readonly details?: Record<string, unknown>,
            options?: ErrorOptions,
        ) {
            super(message, options);
        }
    }
    return { ApiResponseError };
});
vi.mock('@/lib/api/credits', () => ({ subscriptionsAPI: { changePlan } }));
vi.mock('@/lib/api/billing', () => ({ billingAPI: billing }));

import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';
import * as actions from './billing';

const BILLING = 'dashboard.settings.billing';

/** Each action, the text for an unknown failure, and the reason it gives for a known status. */
const ACTIONS = [
    {
        name: 'changePlanAction',
        api: changePlan,
        run: () => actions.changePlanAction('pro'),
        failure: 'plans.changeError',
        reasons: { 400: 'changesOff', 403: 'paidPlan', 404: 'planNotFound' },
    },
    {
        name: 'startCreditCheckoutAction',
        api: billing.startCreditCheckout,
        run: () => actions.startCreditCheckoutAction('pack'),
        failure: 'credits.checkoutError',
        reasons: { 400: 'packGone', 503: 'cardPaymentsOff' },
    },
    {
        name: 'startPlanCheckoutAction',
        api: billing.startPlanCheckout,
        run: () => actions.startPlanCheckoutAction('pro'),
        failure: 'credits.checkoutError',
        reasons: { 400: 'planNotForSale', 404: 'planNotFound', 503: 'cardPaymentsOff' },
    },
    {
        name: 'updateAutoRechargeAction',
        api: billing.updateAutoRecharge,
        run: () => actions.updateAutoRechargeAction({ enabled: true }),
        failure: 'autoRecharge.saveError',
        reasons: { 400: 'rechargeInvalid', 409: 'rechargeNeedsCard', 503: 'cardPaymentsOff' },
    },
    {
        name: 'updatePaygAction',
        api: billing.updatePayg,
        run: () => actions.updatePaygAction({ enabled: true }),
        failure: 'payg.saveError',
        reasons: { 400: 'capOutOfRange', 409: 'paygNeedsCard', 503: 'cardPaymentsOff' },
    },
    {
        name: 'updateSeatsAction',
        api: billing.setSeats,
        run: () => actions.updateSeatsAction(2),
        failure: 'seats.saveError',
        reasons: { 400: 'seatsInUse', 409: 'seatsNotSold', 503: 'cardPaymentsOff' },
    },
    {
        name: 'cancelSubscriptionAction',
        api: billing.cancelSubscription,
        run: () => actions.cancelSubscriptionAction(),
        failure: 'currentPlan.cancelError',
        reasons: { 409: 'nothingToCancel', 503: 'cardPaymentsOff' },
    },
    {
        name: 'resumeSubscriptionAction',
        api: billing.resumeSubscription,
        run: () => actions.resumeSubscriptionAction(),
        failure: 'currentPlan.resumeError',
        reasons: { 409: 'alreadyEnded', 503: 'cardPaymentsOff' },
    },
    {
        name: 'openBillingPortalAction',
        api: billing.billingPortal,
        run: () => actions.openBillingPortalAction(),
        failure: 'pastDue.error',
        reasons: { 409: 'noBillingAccount', 503: 'cardPaymentsOff' },
    },
    {
        name: 'startPaymentMethodSetupAction',
        api: billing.startPaymentMethodSetup,
        run: () => actions.startPaymentMethodSetupAction(),
        failure: 'paymentMethod.addError',
        reasons: { 503: 'cardPaymentsOff' },
    },
    {
        name: 'setDefaultPaymentMethodAction',
        api: billing.setDefaultPaymentMethod,
        run: () => actions.setDefaultPaymentMethodAction('pm-1'),
        failure: 'paymentMethod.defaultError',
        reasons: { 404: 'methodGone', 503: 'cardPaymentsOff' },
    },
    {
        name: 'removePaymentMethodAction',
        api: billing.removePaymentMethod,
        run: () => actions.removePaymentMethodAction('pm-1'),
        failure: 'paymentMethod.removeError',
        reasons: { 404: 'methodGone', 409: 'lastMethod', 503: 'cardPaymentsOff' },
    },
];

/** Actions that only open a page of the payment provider. */
const OPENS_A_PAGE = new Set([
    'startCreditCheckoutAction',
    'startPlanCheckoutAction',
    'openBillingPortalAction',
    'startPaymentMethodSetupAction',
]);

const REFUSALS = ACTIONS.flatMap(({ name, api, run, reasons }) =>
    Object.entries(reasons).map(([status, reason]) => ({
        name,
        api,
        run,
        status: Number(status),
        reason,
    })),
);

describe('a failed billing action', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        page.locale = 'de';
    });

    it.each(REFUSALS)(
        '$name gives the reason for $status in the page language',
        async ({ api, run, status, reason }) => {
            api.mockRejectedValue(new ApiResponseError('internal detail', status));

            const result = await run();

            expect(result.success).toBe(false);
            expect(result.error).toBe(rawText('de', `${BILLING}.refusals.${reason}`));
        },
    );

    it.each(ACTIONS)(
        '$name names what failed for any other error',
        async ({ api, run, failure }) => {
            const text = rawText('de', `${BILLING}.${failure}`);

            api.mockRejectedValue(new ApiResponseError('internal detail', 418));
            expect((await run()).error).toBe(text);

            api.mockRejectedValue(new TypeError('fetch failed'));
            expect((await run()).error).toBe(text);
        },
    );

    it.each(ACTIONS)(
        '$name does not blame the account when the payment provider did not answer',
        async ({ name, api, run }) => {
            api.mockRejectedValue(
                new ApiResponseError('Payment method not found', 409, 'billing_provider_no_answer'),
            );

            const text = OPENS_A_PAGE.has(name) ? 'nothingChanged' : 'mayHaveChanged';
            expect((await run()).error).toBe(rawText('de', `${BILLING}.noAnswer.${text}`));
        },
    );

    it.each(ACTIONS)(
        '$name says so too when the lost connection comes as an unexpected error of the API',
        async ({ name, api, run }) => {
            const code = 'billing_provider_no_answer';
            const cause = new ApiResponseError('Internal server error', 500, code);
            const text500 = 'Auf dem Server ist ein Fehler aufgetreten.';
            api.mockRejectedValue(new ApiResponseError(text500, 500, code, undefined, { cause }));

            const text = OPENS_A_PAGE.has(name) ? 'nothingChanged' : 'mayHaveChanged';
            expect((await run()).error).toBe(rawText('de', `${BILLING}.noAnswer.${text}`));
        },
    );

    it.each([
        ['billing_provider_refused', 409, 'currentPlan.cancelError'],
        ['billing_provider_error', 409, 'currentPlan.cancelError'],
        ['billing_not_configured', 503, 'refusals.cardPaymentsOff'],
        ['subscription_ended', 409, 'refusals.alreadyEnded'],
        ['no_active_subscription', 409, 'refusals.nothingToCancel'],
    ])('reads the reason from the code %s first', async (code, status, text) => {
        billing.cancelSubscription.mockRejectedValue(
            new ApiResponseError('internal detail', status, code),
        );

        const result = await actions.cancelSubscriptionAction();

        expect(result.error).toBe(rawText('de', `${BILLING}.${text}`));
    });

    it('says that the change may be there when the API itself did not answer', async () => {
        const text = 'Der Server hat nicht geantwortet.';
        billing.setSeats.mockRejectedValue(new NoAnswerError(text, new TypeError('fetch failed')));

        expect((await actions.updateSeatsAction(2)).error).toBe(text);
    });

    it.each(ACTIONS)(
        '$name does not say that card payments are off when a gateway gave no reason',
        async ({ api, run }) => {
            const text = 'Der Server hat nicht geantwortet.';
            const answer = new ApiResponseError('Service Unavailable', 503);
            api.mockRejectedValue(
                new ApiResponseError(text, 503, undefined, undefined, { cause: answer }),
            );

            expect((await run()).error).toBe(text);
        },
    );

    it('says in English what it said before', async () => {
        page.locale = 'en';
        changePlan.mockRejectedValue(new ApiResponseError('internal detail', 403));

        const result = await actions.changePlanAction('pro');

        expect(result.error).toBe(
            'Paid plans are activated through billing and cannot be self-assigned.',
        );
    });
});
