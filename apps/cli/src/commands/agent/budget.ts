import { Command } from 'commander';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveAgentId } from './agents';
import { formatMoney } from './run-output';

export interface AgentBudget {
    currentSpendCents: number;
    /** What it may spend in one period, or null without a limit. */
    capCents: number | null;
    intervalUnit: string | null;
    periodStart: string;
    periodEnd: string;
    currency: string;
}

export async function loadBudget(agentId: string): Promise<AgentBudget> {
    return fleetRequest<AgentBudget>({ method: 'GET', path: `/agents/${agentId}/budget` });
}

/** `$4.20 of $20.00 spent, starts again on 1/1/2027`. */
export function describeBudget(budget: AgentBudget): string {
    const spent = formatMoney(budget.currentSpendCents, budget.currency);
    const start = new Date(budget.periodStart).toLocaleDateString();
    if (budget.capCents === null) {
        return `${spent} spent since ${start}, no limit`;
    }
    const cap = formatMoney(budget.capCents, budget.currency);
    const end = new Date(budget.periodEnd).toLocaleDateString();
    return `${spent} of ${cap} spent since ${start}, starts again on ${end}`;
}

const command = new Command('budget')
    .description('Show what an Agent spent and what it may spend')
    .argument('<agent>', 'Its name or id');

export const budgetCommand = addJsonOption(command).action(
    async (reference: string, options: ScriptOptions) => {
        await runPlatformCommand(
            options,
            async () => loadBudget(await resolveAgentId(reference)),
            (budget) => console.log(describeBudget(budget)),
        );
    },
);
