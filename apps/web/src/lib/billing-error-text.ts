import { getTranslations } from 'next-intl/server';
import { accountRequiredMessageOf } from '@/lib/anonymous/account-required';
import { ApiResponseError } from '@/lib/api/server-api';

/** Why the billing API refuses; each is a `dashboard.settings.billing.refusals.*` message. */
type BillingRefusal =
    | 'paidPlan'
    | 'changesOff'
    | 'planNotFound'
    | 'cardPaymentsOff'
    | 'packGone'
    | 'planNotForSale'
    | 'rechargeNeedsCard'
    | 'rechargeInvalid'
    | 'paygNeedsCard'
    | 'capOutOfRange'
    | 'seatsInUse'
    | 'seatsNotSold'
    | 'nothingToCancel'
    | 'alreadyEnded'
    | 'noBillingAccount'
    | 'methodGone'
    | 'lastMethod';

/** What failed, in the billing page's own words. */
type BillingFailure =
    | 'plans.changeError'
    | 'credits.checkoutError'
    | 'autoRecharge.saveError'
    | 'payg.saveError'
    | 'seats.saveError'
    | 'currentPlan.cancelError'
    | 'currentPlan.resumeError'
    | 'pastDue.error'
    | 'paymentMethod.addError'
    | 'paymentMethod.defaultError'
    | 'paymentMethod.removeError';

/**
 * The reason behind each `code` of the billing API. `null` = none a person can act on, so only the
 * failure is named. A code that means something else in each action is left out: there the status
 * decides.
 */
const REFUSAL_OF_CODE: ReadonlyMap<string, BillingRefusal | null> = new Map([
    ['billing_provider_refused', null],
    ['billing_provider_error', null],
    ['billing_not_configured', 'cardPaymentsOff'],
    ['subscription_ended', 'alreadyEnded'],
    ['no_billing_account', 'noBillingAccount'],
    ['payment_method_not_found', 'methodGone'],
    ['last_payment_method', 'lastMethod'],
    ['unknown_credit_pack', 'packGone'],
    ['unknown_plan', 'planNotFound'],
    ['plan_not_purchasable', 'planNotForSale'],
    ['payg_cap_out_of_range', 'capOutOfRange'],
    ['seats_below_usage', 'seatsInUse'],
    ['seats_not_purchasable', 'seatsNotSold'],
]);

type RefusalsByStatus = Partial<Record<number, BillingRefusal>>;

/**
 * The text a person reads when a billing action fails, in the page language.
 *
 * The API's own sentence is never shown. Its `code` gives the reason; without one, `refusals`
 * gives the reason behind each HTTP status the action knows. Every other error is only named by
 * `failure`.
 */
export async function billingErrorText(
    error: unknown,
    failure: BillingFailure,
    refusals: RefusalsByStatus,
): Promise<string> {
    const accountRequired = accountRequiredMessageOf(error);
    if (accountRequired) return accountRequired;

    const t = await getTranslations('dashboard.settings.billing');
    if (!(error instanceof ApiResponseError)) return t(failure);

    const refusal = refusalOf(error, refusals);
    if (!refusal) return t(failure);
    return t(`refusals.${refusal}`);
}

function refusalOf(error: ApiResponseError, refusals: RefusalsByStatus): BillingRefusal | null {
    const ofCode = REFUSAL_OF_CODE.get(error.code ?? '');
    if (ofCode !== undefined) return ofCode;
    return refusals[error.statusCode] ?? null;
}
