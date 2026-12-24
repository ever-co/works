'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { subscriptionsAPI } from '@/lib/api/credits';
import { billingAPI, type PlanCheckoutOptions } from '@/lib/api/billing';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
// Security: HTTP status codes become generic client-safe messages; raw backend
// strings are never forwarded.
import { billingErrorText } from '@/lib/billing-error-text';

/**
 * Wave 13 — server action for the Billing page's plan switcher.
 *
 * Self-service moves are FREE-plan-only by design (EW-711 #23): the API
 * rejects paid plans with 403; a paid tier is activated only through a
 * billing-verified path once a payment provider is wired. Returns a
 * discriminated union (never throws) — production redacts thrown server
 * action error messages, so the client must branch on the return value.
 */
export async function changePlanAction(planCode: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await subscriptionsAPI.changePlan(planCode);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        return { success: true as const, plan: result.plan, error: null };
    } catch (error) {
        // Security: log full error server-side; return a generic client-safe message.
        console.error('[changePlanAction]', error);
        const message = await billingErrorText(error, 'plans.changeError', {
            400: 'changesOff',
            403: 'paidPlan',
            404: 'planNotFound',
        });
        return {
            success: false as const,
            plan: null,
            error: message,
        };
    }
}

/**
 * Start a credit top-up (billing PRD §3.2).
 *
 * The client sends a PACK ID and nothing else; the API prices it from its
 * own table and rejects any amount field outright, so no price can be
 * influenced from the browser. Returns the provider redirect URL as a
 * discriminated union — the caller navigates (a server-action redirect()
 * to an external origin is not what we want here, since the client needs
 * to handle the failure branch inline).
 */
export async function startCreditCheckoutAction(packId: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.startCreditCheckout(packId);
        return { success: true as const, url: result.url, error: null };
    } catch (error) {
        // Security: log full error server-side; return a generic client-safe message.
        console.error('[startCreditCheckoutAction]', error);
        const message = await billingErrorText(
            error,
            'credits.checkoutError',
            {
                400: 'packGone',
                503: 'cardPaymentsOff',
            },
            { changesNothing: true },
        );
        return {
            success: false as const,
            url: null,
            error: message,
        };
    }
}

/**
 * Start a paid-plan checkout (audit B24).
 *
 * The client sends a PLAN CODE and nothing else; the API prices it from
 * `subscription_plans`, refuses free plans, builds the return URLs
 * itself and scopes everything to the session user. Returns the provider
 * redirect URL as a discriminated union so the caller can render the
 * failure branch inline (production redacts thrown server-action
 * messages).
 */
export async function startPlanCheckoutAction(planCode: string, options: PlanCheckoutOptions = {}) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        // Pure pass-through. `interval` and `seats` are hints about WHICH
        // catalog SKU to price; the amount is still resolved server-side from
        // `subscription_plans` and the client can never name a price.
        const result = await billingAPI.startPlanCheckout(planCode, options);
        return { success: true as const, url: result.url, error: null };
    } catch (error) {
        // Security: log full error server-side; return a generic client-safe message.
        console.error('[startPlanCheckoutAction]', error);
        const message = await billingErrorText(
            error,
            'credits.checkoutError',
            {
                400: 'planNotForSale',
                404: 'planNotFound',
                503: 'cardPaymentsOff',
            },
            { changesNothing: true },
        );
        return {
            success: false as const,
            url: null,
            error: message,
        };
    }
}

/** Update threshold-triggered auto-recharge (billing PRD §3.4). */
export async function updateAutoRechargeAction(settings: {
    enabled: boolean;
    thresholdCredits?: number;
    packId?: string;
}) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.updateAutoRecharge(settings);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        return { success: true as const, enabled: result.enabled, error: null };
    } catch (error) {
        console.error('[updateAutoRechargeAction]', error);
        const message = await billingErrorText(error, 'autoRecharge.saveError', {
            400: 'rechargeInvalid',
            409: 'rechargeNeedsCard',
            503: 'cardPaymentsOff',
        });
        return {
            success: false as const,
            enabled: null,
            error: message,
        };
    }
}

/**
 * Enable / disable / re-cap pay-as-you-go (billing spec §3.5). Returns a
 * discriminated union rather than throwing — production redacts thrown
 * server-action messages, so the client branches on the return value.
 */
export async function updatePaygAction(settings: {
    enabled?: boolean;
    monthlyCapCredits?: number;
}) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.updatePayg(settings);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        const { status: _status, ...payg } = result;
        return { success: true as const, payg, error: null };
    } catch (error) {
        console.error('[updatePaygAction]', error);
        const message = await billingErrorText(error, 'payg.saveError', {
            400: 'capOutOfRange',
            409: 'paygNeedsCard',
            503: 'cardPaymentsOff',
        });
        return {
            success: false as const,
            payg: null,
            error: message,
        };
    }
}

/** Set the TOTAL seats the account wants (billing spec §3.6 / FR-29). */
export async function updateSeatsAction(seats: number) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.setSeats(seats);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        const { status: _status, ...seatsState } = result;
        return { success: true as const, seats: seatsState, error: null };
    } catch (error) {
        console.error('[updateSeatsAction]', error);
        const message = await billingErrorText(error, 'seats.saveError', {
            400: 'seatsInUse',
            409: 'seatsNotSold',
            503: 'cardPaymentsOff',
        });
        return {
            success: false as const,
            seats: null,
            error: message,
        };
    }
}

/**
 * Cancel the subscription at the end of the paid period (audit B07).
 *
 * Returns a discriminated union rather than throwing — production
 * redacts thrown server-action messages, so the client must branch on
 * the return value. 409 means "nothing to cancel", which is also the
 * answer a cross-account attempt would get.
 */
export async function cancelSubscriptionAction() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.cancelSubscription();
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        return { success: true as const, subscription: result.subscription, error: null };
    } catch (error) {
        console.error('[cancelSubscriptionAction]', error);
        const message = await billingErrorText(error, 'currentPlan.cancelError', {
            409: 'nothingToCancel',
            503: 'cardPaymentsOff',
        });
        return { success: false as const, subscription: null, error: message };
    }
}

/** Undo a pending at-period-end cancellation (audit B07). */
export async function resumeSubscriptionAction() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.resumeSubscription();
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        return { success: true as const, subscription: result.subscription, error: null };
    } catch (error) {
        console.error('[resumeSubscriptionAction]', error);
        const message = await billingErrorText(error, 'currentPlan.resumeError', {
            409: 'alreadyEnded',
            503: 'cardPaymentsOff',
        });
        return {
            success: false as const,
            subscription: null,
            error: message,
        };
    }
}

/**
 * Open the provider's hosted billing portal — the PAST_DUE recovery
 * action (audit B08). The URL comes from the API, which builds the
 * return URL from its own WEB_URL; nothing from the browser is trusted.
 */
export async function openBillingPortalAction() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.billingPortal();
        return { success: true as const, url: result.url, error: null };
    } catch (error) {
        console.error('[openBillingPortalAction]', error);
        const message = await billingErrorText(
            error,
            'pastDue.error',
            {
                409: 'noBillingAccount',
                503: 'cardPaymentsOff',
            },
            { changesNothing: true },
        );
        return { success: false as const, url: null, error: message };
    }
}

/**
 * Start a hosted card capture (billing PRD §3.3, audit B10 + B25).
 *
 * Returns the PROVIDER'S hosted-element URL for the client to navigate
 * to. No card field is sent — there is none to send: the PAN and CVC are
 * entered on the provider's own page and never transit this app, this
 * action, or our API. All we ever get back is an opaque reference plus
 * brand / last four / expiry.
 */
export async function startPaymentMethodSetupAction() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        const result = await billingAPI.startPaymentMethodSetup();
        return { success: true as const, url: result.url, error: null };
    } catch (error) {
        // Security: log full error server-side; return a generic client-safe message.
        console.error('[startPaymentMethodSetupAction]', error);
        const message = await billingErrorText(
            error,
            'paymentMethod.addError',
            {
                503: 'cardPaymentsOff',
            },
            { changesNothing: true },
        );
        return {
            success: false as const,
            url: null,
            error: message,
        };
    }
}

/** Promote a stored card to the default — the "replace" action. */
export async function setDefaultPaymentMethodAction(id: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        await billingAPI.setDefaultPaymentMethod(id);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_PAYMENT_METHOD);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        return { success: true as const, error: null };
    } catch (error) {
        console.error('[setDefaultPaymentMethodAction]', error);
        const message = await billingErrorText(error, 'paymentMethod.defaultError', {
            404: 'methodGone',
            503: 'cardPaymentsOff',
        });
        return { success: false as const, error: message };
    }
}

/**
 * Remove a stored card.
 *
 * A 409 here is the deliberate "last payment method on an active paid
 * subscription" refusal — surfaced as guidance to add a replacement
 * first, not as a generic failure.
 */
export async function removePaymentMethodAction(id: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    try {
        await billingAPI.removePaymentMethod(id);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_PAYMENT_METHOD);
        revalidatePath(ROUTES.DASHBOARD_SETTINGS_BILLING);
        return { success: true as const, error: null };
    } catch (error) {
        console.error('[removePaymentMethodAction]', error);
        const message = await billingErrorText(error, 'paymentMethod.removeError', {
            404: 'methodGone',
            409: 'lastMethod',
            503: 'cardPaymentsOff',
        });
        return { success: false as const, error: message };
    }
}
