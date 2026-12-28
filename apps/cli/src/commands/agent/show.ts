import { Command } from 'commander';
import chalk from 'chalk';
import type { AgentStatusDto } from '@ever-works/contracts';
import type { AgentRun } from '../../services/agent-runs';
import { webAddress } from '../../services/web-address';
import { oneLine, plainText } from '../../utils/plain-text';
import { orNull, runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetTable } from '../fleet/fleet-output';
import { findAgent, type Agent } from './agents';
import { describeBudget, loadBudget, type AgentBudget } from './budget';
import { loadOpenRuns } from './open-runs';
import { countRuns } from './run-output';
import { describeAgentState, loadStates } from './states';

interface AgentDetail {
    agent: Agent;
    url: string;
    state: AgentStatusDto | null;
    openRuns: AgentRun[];
    /** Null for an Agent of somebody else: only the owner reads it. */
    budget: AgentBudget | null;
}

async function loadDetail(reference: string): Promise<AgentDetail> {
    const agent = await findAgent(reference);
    const [states, openRuns, budget, url] = await Promise.all([
        loadStates([agent]),
        loadOpenRuns(agent.id),
        orNull(loadBudget(agent.id)),
        webAddress(`/agents/${agent.id}`),
    ]);
    return { agent, url, state: states.get(agent.id) ?? null, openRuns, budget };
}

function describeSchedule(agent: Agent): string {
    if (!agent.heartbeatCadence) {
        return 'starts only when asked';
    }
    if (!agent.nextHeartbeatAt) {
        return agent.heartbeatCadence;
    }
    const next = new Date(agent.nextHeartbeatAt).toLocaleString();
    return `${agent.heartbeatCadence}, next ${next}`;
}

function printDetail({ agent, url, state, openRuns, budget }: AgentDetail): void {
    const facts = [
        ['State', describeAgentState(agent, state ?? undefined)],
        ['Schedule', describeSchedule(agent)],
    ];
    if (budget) facts.push(['Budget', describeBudget(budget)]);
    if (agent.title) facts.unshift(['Title', plainText(agent.title)]);
    if (state?.heldCount)
        facts.push(['Held back', `${countRuns(state.heldCount)}, until you resume it`]);
    facts.push(['Id', agent.id], ['Address', url]);

    console.log(chalk.bold(plainText(agent.name)));
    console.log(fleetTable(facts.map(([name, value]) => [chalk.gray(`${name}:`), value])));
    if (openRuns.length > 0) {
        console.log(chalk.bold('\nRuns that go on'));
        const rows = openRuns.map((run) => [
            run.id,
            run.status,
            oneLine(run.currentActivity ?? '', 80),
        ]);
        console.log(fleetTable(rows));
    }
}

const command = new Command('show')
    .description('Open an Agent: its state, schedule, budget and the runs that go on')
    .argument('<agent>', 'Its name or id');

export const showCommand = addJsonOption(command).action(
    async (reference: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => loadDetail(reference), printDetail);
    },
);
