import { BudgetExceededException } from '@ever-works/agent/budgets';

/** The `error` object of the chat route for an account stopped at its own monthly cap. */
export interface AccountBudgetRefusal {
    readonly message: string;
    readonly type: 'budget_exceeded';
    readonly code: 'account_budget_exceeded';
    readonly spentCents: number;
    readonly capCents: number;
    readonly currency: string;
    readonly resetsAt?: string;
}

/**
 * What the chat route answers, with a 402, when the account-wide monthly cap
 * refused the call. The amounts travel beside the message so the web chat can
 * name the cap in the person's own language. `null` for every other error.
 */
export function accountBudgetRefusal(error: unknown): AccountBudgetRefusal | null {
    if (!(error instanceof BudgetExceededException)) return null;
    const { details } = error;
    if (details.scope !== 'account') return null;
    return {
        message: error.message,
        type: 'budget_exceeded',
        code: 'account_budget_exceeded',
        spentCents: details.currentSpendCents,
        capCents: details.capCents,
        currency: details.currency,
        resetsAt: details.resetsAt,
    };
}
