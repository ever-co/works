import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import {
    BillingProviderError,
    billingProviderFailureOf,
    payerTextOf,
} from '@ever-works/agent/subscriptions';

/**
 * Why a billing request was refused. Several reasons share one HTTP status, so a client that wants
 * to name the reason reads `code`. The status and the message stay what they were without it.
 */
export const BILLING_ERROR_CODES = {
    notConfigured: 'billing_not_configured',
    /** No clear answer: the change may have gone through although the reply was lost. */
    providerNoAnswer: 'billing_provider_no_answer',
    providerRefused: 'billing_provider_refused',
    /** The provider answered, but something is missing there, such as a price. */
    providerError: 'billing_provider_error',
    noActiveSubscription: 'no_active_subscription',
    subscriptionEnded: 'subscription_ended',
    noBillingAccount: 'no_billing_account',
    paymentMethodRequired: 'payment_method_required',
    paymentMethodNotFound: 'payment_method_not_found',
    lastPaymentMethod: 'last_payment_method',
    unknownCreditPack: 'unknown_credit_pack',
    unknownPlan: 'unknown_plan',
    planNotPurchasable: 'plan_not_purchasable',
    activePlanSubscription: 'active_plan_subscription',
    licenceAlreadyOwned: 'licence_already_owned',
    checkoutSessionNotFound: 'checkout_session_not_found',
    paygCapOutOfRange: 'payg_cap_out_of_range',
    seatsNotPurchasable: 'seats_not_purchasable',
    seatsBelowUsage: 'seats_below_usage',
} as const;

export type BillingErrorCode = (typeof BILLING_ERROR_CODES)[keyof typeof BILLING_ERROR_CODES];

const CODE_OF_PROVIDER_ERROR: Readonly<Record<string, BillingErrorCode>> = {
    'no-answer': BILLING_ERROR_CODES.providerNoAnswer,
    refused: BILLING_ERROR_CODES.providerRefused,
    'no-billing-profile': BILLING_ERROR_CODES.paymentMethodRequired,
    'no-payment-method': BILLING_ERROR_CODES.paymentMethodRequired,
    'payment-method-not-found': BILLING_ERROR_CODES.paymentMethodNotFound,
};

/** For a failure whose own text is not written for the person who pays. */
const NEUTRAL_TEXTS = {
    'no-answer': 'Internal server error',
    refused: 'The card provider did not accept this request. Try again later, or contact support.',
};

const logger = new Logger('Billing');

/** The exception with this message, as before, and the reason's code in its body. */
export function billingRefusal(
    Refusal: Type<HttpException>,
    error: Error,
    code: BillingErrorCode,
): HttpException {
    const body = new Refusal(error.message).getResponse() as Record<string, unknown>;
    return new Refusal({ ...body, code });
}

export function codeOfProviderError(error: BillingProviderError): BillingErrorCode {
    return CODE_OF_PROVIDER_ERROR[error.code ?? ''] ?? BILLING_ERROR_CODES.providerError;
}

/**
 * An error the payment provider's client threw, with its code. It keeps the status Nest gives such
 * an error on its own. The provider's text goes to the log, and to the person only when it is
 * written for them. Any other error comes back untouched.
 */
export function codedProviderFailure(error: unknown): unknown {
    if (error instanceof HttpException) return error;
    const failure = billingProviderFailureOf(error);
    if (!failure) return error;
    const { statusCode, stack } = error as Error & { statusCode?: number };
    logger.error(`The payment provider failed (${failure})`, stack);
    const code = CODE_OF_PROVIDER_ERROR[failure];
    const status = statusCode ?? HttpStatus.INTERNAL_SERVER_ERROR;
    const text = payerTextOf(error) ?? NEUTRAL_TEXTS[failure];
    return new HttpException({ statusCode: status, message: text, code }, status, { cause: error });
}
