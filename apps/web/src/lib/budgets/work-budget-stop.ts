import { errorOfBody } from './account-budget-stop';

const WORK_BUDGET_STOP_CODE = 'work_budget_exceeded';
const OTHER_BUDGET_STOP_CODE = 'budget_exceeded';

/** The cap of a Work, as told to somebody who may see what the Work spends. */
export interface WorkCap {
    readonly workId: string;
    readonly workName: string;
    /** Set when the cap is the one for a single plugin. */
    readonly pluginId?: string;
    readonly capCents: number;
    readonly currency: string;
    readonly canRaiseCap: boolean;
}

/** A spending cap below the account's own that refused an AI call. */
export interface WorkBudgetStop {
    /** Null when the reader may not see it, or when it is another kind of cap. */
    readonly cap: WorkCap | null;
    /** When spending starts again by itself (ISO time). */
    readonly resetsAt?: string;
}

/** The cap an API error body names, or null when something else went wrong. */
export function readWorkBudgetStop(text: string | null | undefined): WorkBudgetStop | null {
    const error = errorOfBody(text);
    if (error === null) return null;
    if (error.code === OTHER_BUDGET_STOP_CODE) return { cap: null };
    if (error.code !== WORK_BUDGET_STOP_CODE) return null;
    return { cap: workCapOf(error), resetsAt: textOf(error.resetsAt) };
}

/** The text that carries the cap on a chat stream; `readWorkBudgetStop` reads it back. */
export function workBudgetStopText(stop: WorkBudgetStop): string {
    const { cap, resetsAt } = stop;
    return JSON.stringify({ error: { code: WORK_BUDGET_STOP_CODE, ...cap, resetsAt } });
}

function workCapOf(error: Record<string, unknown>): WorkCap | null {
    const workId = textOf(error.workId);
    const workName = textOf(error.workName);
    const { capCents } = error;
    if (!workId || !workName) return null;
    if (typeof capCents !== 'number') return null;
    return {
        workId,
        workName,
        pluginId: textOf(error.pluginId),
        capCents,
        currency: textOf(error.currency) ?? 'usd',
        canRaiseCap: error.canRaiseCap === true,
    };
}

function textOf(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    return value;
}
