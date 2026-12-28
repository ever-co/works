import { formatBudgetAmount } from '../budgets/budget-exceeded.exception';

/** Why a run ended at its own spend cap (`agent_runs.budgetCapCents`). */
export const RUN_BUDGET_REACHED = 'run_budget_reached';

/** `$5.00`: the cap of one run as people read it. Usage is priced in US dollars. */
export function formatRunBudgetCap(capCents: number): string {
    return formatBudgetAmount(capCents, 'usd');
}

/** The sentence a run stopped at its own cap ends with. */
export function runBudgetStopSentence(capCents: number): string {
    return `Stopped at the cap of ${formatRunBudgetCap(capCents)} for one run.`;
}
