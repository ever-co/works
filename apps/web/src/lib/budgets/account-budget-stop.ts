import { ROUTES } from '@/lib/constants';

/** Where a person raises the account-wide monthly cap, or allows overage. */
export const ACCOUNT_BUDGETS_HREF = `${ROUTES.DASHBOARD_SETTINGS_WORK_AGENT}#account-budgets`;

const ACCOUNT_BUDGET_STOP_CODE = 'account_budget_exceeded';

/** The account-wide monthly cap that refused an AI call. */
export interface AccountBudgetStop {
    readonly capCents: number;
    readonly currency: string;
}

/** The cap an API error body names, or null when something else went wrong. */
export function readAccountBudgetStop(text: string | null | undefined): AccountBudgetStop | null {
    const error = errorOfBody(text);
    if (error?.code !== ACCOUNT_BUDGET_STOP_CODE) return null;
    if (typeof error.capCents !== 'number') return null;
    const currency = typeof error.currency === 'string' ? error.currency : 'usd';
    return { capCents: error.capCents, currency };
}

/** The text that carries the cap on a chat stream; `readAccountBudgetStop` reads it back. */
export function accountBudgetStopText(stop: AccountBudgetStop): string {
    return JSON.stringify({ error: { code: ACCOUNT_BUDGET_STOP_CODE, ...stop } });
}

function errorOfBody(text: string | null | undefined): Record<string, unknown> | null {
    if (!text) return null;
    try {
        const body = JSON.parse(text) as { error?: unknown } | null;
        const error = body?.error;
        if (!error || typeof error !== 'object') return null;
        return error as Record<string, unknown>;
    } catch {
        return null;
    }
}
