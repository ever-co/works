import { getTranslations } from 'next-intl/server';
import { accountRequiredMessageOf } from '@/lib/anonymous/account-required';
import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';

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

/** The payment provider gave the API no clear answer, so nobody knows what became of the change. */
const PROVIDER_NO_ANSWER = 'billing_provider_no_answer';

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

interface BillingAction {
    /** It only opens a page of the payment provider. */
    changesNothing?: boolean;
}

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
    { changesNothing = false }: BillingAction = {},
): Promise<string> {
    const accountRequired = accountRequiredMessageOf(error);
    if (accountRequired) return accountRequired;
    if (error instanceof NoAnswerError) return error.message;

    const t = await getTranslations('dashboard.settings.billing');
    if (!(error instanceof ApiResponseError)) return t(failure);

    if (error.code === PROVIDER_NO_ANSWER) {
        if (changesNothing) return t('noAnswer.nothingChanged');
        return t('noAnswer.mayHaveChanged');
    }
    if (hasNoReason(error)) return error.message;

    const refusal = refusalOf(error, refusals);
    if (!refusal) return t(failure);
    return t(`refusals.${refusal}`);
}

/**
 * The server or a gateway failed without a reason. The text of such an error is already in the page
 * language, and asks to look first when the change may have been made.
 */
function hasNoReason(error: ApiResponseError): boolean {
    return error.cause instanceof ApiResponseError;
}

function refusalOf(error: ApiResponseError, refusals: RefusalsByStatus): BillingRefusal | null {
    const ofCode = REFUSAL_OF_CODE.get(error.code ?? '');
    if (ofCode !== undefined) return ofCode;
    return refusals[error.statusCode] ?? null;
}
