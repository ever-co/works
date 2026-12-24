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
 * The text a person reads when a billing action fails, in the page language.
 *
 * The API's own sentence is never shown. `refusals` gives the reason behind each HTTP status
 * the action knows; every other error is only named by `failure`.
 */
export async function billingErrorText(
    error: unknown,
    failure: BillingFailure,
    refusals: Partial<Record<number, BillingRefusal>>,
): Promise<string> {
    const accountRequired = accountRequiredMessageOf(error);
    if (accountRequired) return accountRequired;

    const t = await getTranslations('dashboard.settings.billing');
    if (!(error instanceof ApiResponseError)) return t(failure);

    const refusal = refusals[error.statusCode];
    if (!refusal) return t(failure);
    return t(`refusals.${refusal}`);
}
