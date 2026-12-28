import { HttpException, HttpStatus } from '@nestjs/common';
import type { WorkBudgetScope } from '@src/entities/work-budget.entity';

/** Which cap refused the call: one of a Work's budgets, or the account's own monthly cap. */
export type BudgetExceededScope = WorkBudgetScope | 'account';

export interface BudgetExceededDetails {
    /** `null` when the account's own cap refused the call. */
    readonly workId: string | null;
    readonly scope: BudgetExceededScope;
    readonly pluginId?: string | null;
    readonly currentSpendCents: number;
    readonly capCents: number;
    readonly currency: string;
    /** When spending may start again by itself (ISO time). Set for the account's own cap. */
    readonly resetsAt?: string;
}

/** Where a person raises the account-wide cap in the web app. */
export const ACCOUNT_BUDGET_SETTINGS_PATH = '/settings/work-agent#account-budgets';

/**
 * EW-602 — Thrown by BudgetGuardService when a Work has reached its
 * monthly cap and `allowOverage` is false. HTTP 402 Payment Required.
 *
 * The response body carries enough context for the frontend to show
 * a "you've hit your cap; raise it or enable overage" banner with a
 * direct deep-link to the relevant /settings/budgets-usage entry.
 */
export class BudgetExceededException extends HttpException {
    constructor(public readonly details: BudgetExceededDetails) {
        const message =
            details.scope === 'account' ? describeAccountCap(details) : describeWorkCap(details);

        super(
            {
                statusCode: HttpStatus.PAYMENT_REQUIRED,
                error: 'BudgetExceeded',
                message,
                details,
            },
            HttpStatus.PAYMENT_REQUIRED,
        );
    }
}

function describeWorkCap(details: BudgetExceededDetails): string {
    const scopeLabel =
        details.scope === 'plugin' && details.pluginId
            ? `plugin '${details.pluginId}'`
            : 'this Work';
    return `Monthly budget cap reached for ${scopeLabel} (spent ${
        details.currentSpendCents
    } / ${details.capCents} ${details.currency.toUpperCase()} cents). Raise the cap or enable overage in /works/${details.workId}/settings/budgets-usage.`;
}

function describeAccountCap(details: BudgetExceededDetails): string {
    const spent = formatBudgetAmount(details.currentSpendCents, details.currency);
    const cap = formatBudgetAmount(details.capCents, details.currency);
    return (
        `Your account reached its monthly spending cap of ${cap} (spent ${spent}). ` +
        `Raise the cap or allow overage in Settings, Work Agent, Account-wide budgets ` +
        `(${ACCOUNT_BUDGET_SETTINGS_PATH}).`
    );
}

/** Cents as an amount a person reads: `$50.00`, or `50.00 EUR` for another currency. */
export function formatBudgetAmount(cents: number, currency: string): string {
    const amount = (cents / 100).toFixed(2);
    const isUsd = currency.toLowerCase() === 'usd';
    return isUsd ? `$${amount}` : `${amount} ${currency.toUpperCase()}`;
}
