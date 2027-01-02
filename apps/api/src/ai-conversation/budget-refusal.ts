import { BudgetExceededException, type BudgetExceededDetails } from '@ever-works/agent/budgets';
import { WorkBudgetScope } from '@ever-works/agent/entities';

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

/** The `error` object for a Work stopped at one of its own monthly caps. */
export interface WorkBudgetRefusal {
    readonly message: string;
    readonly type: 'budget_exceeded';
    readonly code: 'work_budget_exceeded';
    readonly resetsAt?: string;
    /** The rest only for somebody who may see what the Work spends. */
    readonly workId?: string;
    readonly workName?: string;
    /** Set when the cap is the one for a single plugin. */
    readonly pluginId?: string;
    readonly spentCents?: number;
    readonly capCents?: number;
    readonly currency?: string;
    readonly canRaiseCap?: boolean;
}

/** The `error` object for a cap this route has no words of its own for. */
export interface OtherBudgetRefusal {
    readonly message: string;
    readonly type: 'budget_exceeded';
    readonly code: 'budget_exceeded';
}

export type BudgetRefusal = AccountBudgetRefusal | WorkBudgetRefusal | OtherBudgetRefusal;

/** What somebody who may see the spending of a Work is told about it. */
export interface WorkBudgetReader {
    readonly workName: string;
    readonly canRaiseCap: boolean;
}

const CAP_REACHED = 'A spending cap was reached.';

/**
 * What the chat route answers, with a 402, when a spending cap refused the
 * call. The amounts travel beside the message so the web chat can name the cap
 * in the person's own language. `null` for every other error.
 *
 * `readerOf` answers `null` for somebody who may not see what the Work spends.
 */
export async function budgetRefusal(
    error: unknown,
    readerOf: (workId: string) => Promise<WorkBudgetReader | null>,
): Promise<BudgetRefusal | null> {
    if (!(error instanceof BudgetExceededException)) return null;
    const { details, message } = error;
    switch (details.scope) {
        case 'account':
            return accountRefusal(message, details);
        case WorkBudgetScope.GLOBAL:
        case WorkBudgetScope.PLUGIN:
            return workRefusal(message, details, readerOf);
        default:
            return { message: CAP_REACHED, type: 'budget_exceeded', code: 'budget_exceeded' };
    }
}

async function workRefusal(
    message: string,
    details: BudgetExceededDetails,
    readerOf: (workId: string) => Promise<WorkBudgetReader | null>,
): Promise<WorkBudgetRefusal> {
    const { workId, resetsAt } = details;
    const reader = workId === null ? null : await readerOf(workId);
    const refusal = {
        type: 'budget_exceeded',
        code: 'work_budget_exceeded',
        resetsAt,
    } as const;
    if (workId === null || reader === null) return { message: CAP_REACHED, ...refusal };
    return {
        message,
        ...refusal,
        workId,
        workName: reader.workName,
        pluginId: details.pluginId ?? undefined,
        spentCents: details.currentSpendCents,
        capCents: details.capCents,
        currency: details.currency,
        canRaiseCap: reader.canRaiseCap,
    };
}

function accountRefusal(message: string, details: BudgetExceededDetails): AccountBudgetRefusal {
    return {
        message,
        type: 'budget_exceeded',
        code: 'account_budget_exceeded',
        spentCents: details.currentSpendCents,
        capCents: details.capCents,
        currency: details.currency,
        resetsAt: details.resetsAt,
    };
}
