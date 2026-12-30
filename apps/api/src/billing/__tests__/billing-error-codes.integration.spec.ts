import { type INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
    BillingProvider,
    BillingService,
    PaygService,
    paymentMethodHandle,
    PaymentMethodService,
    PlanSubscriptionService,
    SeatsService,
    StripeBillingProvider,
    SubscriptionService,
} from '@ever-works/agent/subscriptions';
import * as request from 'supertest';

jest.mock('@src/auth', () => {
    const { createParamDecorator } = jest.requireActual('@nestjs/common');
    return {
        AuthSessionGuard: class AuthSessionGuard {
            canActivate = () => true;
        },
        CurrentUser: createParamDecorator(() => ({ userId: 'u1' })),
    };
});
jest.mock('@src/auth/integration/integration-forbidden.guard', () => ({
    IntegrationForbiddenGuard: class IntegrationForbiddenGuard {
        canActivate = () => true;
    },
}));
jest.mock('@src/organizations/organization-membership.service', () => ({
    OrganizationMembershipService: class OrganizationMembershipService {},
}));

import { BillingController, CreditsCheckoutController } from '../billing.controller';
import { PaygController } from '../payg.controller';
import { PaymentMethodController } from '../payment-method.controller';
import { PlanCheckoutController } from '../plan-checkout.controller';
import { SeatsController } from '../seats.controller';

/**
 * What the billing routes answer when they refuse, over HTTP, with the real services and the real
 * provider class. Only the provider's client and the repositories are stand-ins: no network, no key.
 */

const NO_ANSWER = Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' });
const NOT_FOUND_THERE = Object.assign(new Error("No such subscription: 'sub_1'"), {
    type: 'StripeInvalidRequestError',
    code: 'resource_missing',
    statusCode: 404,
});
const CARD = { id: 'pm_1', customer: 'cus_1', card: { brand: 'visa', last4: '4242' } };
const SECOND_CARD = { ...CARD, id: 'pm_2' };
const PROFILE = {
    userId: 'u1',
    providerCustomerId: 'cus_1',
    providerSubscriptionId: 'sub_1',
    subscriptionStatus: 'active',
    defaultPaymentMethodRef: 'pm_1',
};
const SUBSCRIPTION = {
    id: 's1',
    status: 'active',
    providerSubscriptionId: 'sub_1',
    plan: { monthlyPrice: '19.00' },
};

/** A client whose every call fails with `error`. */
function failingClient(error: unknown): any {
    return new Proxy(() => Promise.reject(error), { get: () => failingClient(error) });
}

/** The cards can be listed, and every other call fails with `error`. */
function clientWithCards(cards: unknown[], error: unknown) {
    const paymentMethods = {
        list: async () => ({ data: cards }),
        retrieve: () => Promise.reject(error),
    };
    return { paymentMethods };
}

describe('the reason code of a refused billing request', () => {
    let app: INestApplication;
    let client: any;
    let profile: Record<string, unknown> | null;
    let subscription: Record<string, unknown> | null;
    const savedKey = process.env.STRIPE_SECRET_KEY;

    beforeAll(async () => {
        const rows: Record<string, Record<string, unknown>> = {
            BillingProfileRepository: {
                findByUserId: async () => profile,
                ensure: async () => profile,
            },
            UserSubscriptionRepository: { findActiveByUser: async () => subscription },
            DistributedTaskLockService: {
                runExclusive: async (_key: string, change: () => Promise<unknown>) => ({
                    acquired: true,
                    result: await change(),
                }),
            },
        };
        const emptyRepository = (token: unknown) => {
            const known = rows[(token as { name?: string })?.name ?? ''] ?? {};
            return new Proxy(known, {
                get: (target, key) => {
                    const isNestLookup = typeof key !== 'string' || /^(then|on[A-Z])/.test(key);
                    if (isNestLookup) return undefined;
                    return target[key] ?? (async () => null);
                },
            });
        };
        const module = await Test.createTestingModule({
            controllers: [
                BillingController,
                CreditsCheckoutController,
                PaygController,
                PaymentMethodController,
                PlanCheckoutController,
                SeatsController,
            ],
            providers: [
                BillingService,
                PaygService,
                PaymentMethodService,
                PlanSubscriptionService,
                SeatsService,
                { provide: SubscriptionService, useValue: { isEnabled: () => true } },
                {
                    provide: BillingProvider,
                    // The real client is built once per key, so the stand-in looks up `client` itself.
                    useValue: new StripeBillingProvider(
                        () => new Proxy({}, { get: (_, key) => client[key] }) as any,
                    ),
                },
            ],
        })
            .useMocker(emptyRepository)
            .compile();
        app = module.createNestApplication({ logger: false });
        app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
        await app.init();
    });

    beforeEach(() => {
        process.env.STRIPE_SECRET_KEY = 'sk_test_x';
        client = failingClient(NO_ANSWER);
        profile = { ...PROFILE };
        subscription = null;
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => jest.restoreAllMocks());

    afterAll(async () => {
        await app?.close();
        if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
        else process.env.STRIPE_SECRET_KEY = savedKey;
    });

    const http = () => request(app.getHttpServer());
    const cancel = () => http().post('/api/billing/subscription/cancel');
    const removeCard = () =>
        http().delete(`/api/billing/payment-methods/${paymentMethodHandle('pm_1')}`);

    describe('when the payment provider does not answer', () => {
        const code = 'billing_provider_no_answer';

        it.each([
            ['cancel', 'post', '/api/billing/subscription/cancel', {}],
            ['the portal', 'post', '/api/billing/portal', {}],
            ['buying credits', 'post', '/api/credits/checkout', { packId: 'credits-1000' }],
            ['the list of cards', 'get', '/api/billing/payment-methods', undefined],
        ] as const)('%s keeps its 500 and says so', async (_name, method, url, body) => {
            const answer = await http()[method](url).send(body);

            expect(answer.status).toBe(500);
            expect(answer.body).toEqual({
                statusCode: 500,
                message: 'Internal server error',
                code,
            });
        });

        it('a card that could not be looked up is not mistaken for the last one', async () => {
            client = clientWithCards([CARD, SECOND_CARD], NO_ANSWER);

            const answer = await removeCard();

            expect(answer.status).toBe(409);
            expect(answer.body).toMatchObject({ message: 'Payment method not found', code });
        });

        it('a price that could not be looked up is not mistaken for a missing card', async () => {
            const answer = await http().put('/api/billing/payg').send({ enabled: true });

            expect(answer.status).toBe(409);
            expect(answer.body).toMatchObject({ code });
        });

        it('the return from a checkout says so too', async () => {
            const answer = await http()
                .get('/api/billing/checkout/plan/return')
                .query({ sessionId: 'cs_test_1234567890' });

            expect(answer.status).toBe(409);
            expect(answer.body).toMatchObject({
                message: 'Checkout session could not be read',
                code,
            });
        });
    });

    it('tells a refusal of the provider from a request it did not answer', async () => {
        client = failingClient(NOT_FOUND_THERE);

        const answer = await cancel();

        expect(answer.status).toBe(404);
        expect(answer.body).toEqual({
            statusCode: 404,
            message:
                'The card provider did not accept this request. Try again later, or contact support.',
            code: 'billing_provider_refused',
        });
    });

    it('passes on what the provider wrote for the person who pays', async () => {
        const message = 'Your card has expired.';
        const cardError = { type: 'StripeCardError', statusCode: 402, raw: { message } };
        client = failingClient(Object.assign(new Error(`[req_1] ${message}`), cardError));

        const answer = await cancel();

        expect(answer.status).toBe(402);
        expect(answer.body).toEqual({ statusCode: 402, message, code: 'billing_provider_refused' });
    });

    it('leaves an error of our own without a code', async () => {
        client = failingClient(new TypeError('snapshot is undefined'));

        const answer = await cancel();

        expect(answer.body).toEqual({ statusCode: 500, message: 'Internal server error' });
    });

    it('names every reason the server knows itself', async () => {
        const reasonOf = async (answer: request.Test) => {
            const { status, body } = await answer;
            return `${status} ${body.code}`;
        };

        profile = { ...PROFILE, providerSubscriptionId: null };
        await expect(reasonOf(cancel())).resolves.toBe('409 no_active_subscription');

        profile = { ...PROFILE, subscriptionStatus: 'canceled' };
        const resume = http().post('/api/billing/subscription/resume');
        await expect(reasonOf(resume)).resolves.toBe('409 subscription_ended');

        profile = null;
        const portal = http().post('/api/billing/portal');
        await expect(reasonOf(portal)).resolves.toBe('409 no_billing_account');

        const recharge = http().put('/api/billing/auto-recharge').send({ enabled: true });
        await expect(reasonOf(recharge)).resolves.toBe('409 payment_method_required');

        const payg = http().put('/api/billing/payg').send({ enabled: true });
        await expect(reasonOf(payg)).resolves.toBe('409 payment_method_required');

        const seats = http().post('/api/billing/seats').send({ seats: 5 });
        await expect(reasonOf(seats)).resolves.toBe('409 seats_not_purchasable');

        await expect(reasonOf(removeCard())).resolves.toBe('404 payment_method_not_found');

        profile = { ...PROFILE };
        subscription = SUBSCRIPTION;
        const plan = http().post('/api/billing/checkout/plan').send({ planCode: 'premium' });
        await expect(reasonOf(plan)).resolves.toBe('409 active_plan_subscription');

        client = clientWithCards([CARD], NO_ANSWER);
        await expect(reasonOf(removeCard())).resolves.toBe('409 last_payment_method');

        delete process.env.STRIPE_SECRET_KEY;
        await expect(reasonOf(cancel())).resolves.toBe('503 billing_not_configured');
    });
});
