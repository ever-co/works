import { Command } from 'commander';
import chalk from 'chalk';
import type { AgentStatusDto } from '@ever-works/contracts';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { resolveWorkId } from '../work/works';
import type { Agent, AgentPage } from './agents';
import { describeAgentState, loadStates } from './states';

interface ListOptions extends ScriptOptions {
    status?: string;
    work?: string;
    search?: string;
    limit: string;
    offset?: string;
}

interface ListedAgent extends Agent {
    state: AgentStatusDto | null;
}

interface AgentList {
    agents: ListedAgent[];
    total: number;
}

async function listAgents(options: ListOptions): Promise<AgentList> {
    let workId: string | undefined;
    if (options.work) {
        workId = await resolveWorkId(options.work);
    }
    const page = await fleetRequest<AgentPage>({
        method: 'GET',
        path: '/agents',
        query: {
            status: options.status,
            workId,
            search: options.search,
            limit: options.limit,
            offset: options.offset,
        },
    });
    const states = await loadStates(page.data);
    const agents = page.data.map((agent) => ({ ...agent, state: states.get(agent.id) ?? null }));
    return { agents, total: page.meta.total };
}

function describeLatestRun({ latestRun }: Agent): string {
    if (!latestRun) {
        return '-';
    }
    return `${latestRun.status} ${new Date(latestRun.finishedAt).toLocaleString()}`;
}

function printAgents({ agents, total }: AgentList): void {
    if (agents.length === 0) {
        console.log(chalk.yellow('No Agents found.'));
        return;
    }
    const rows = agents.map((agent) => [
        oneLine(agent.name, 40),
        describeAgentState(agent, agent.state ?? undefined),
        describeLatestRun(agent),
        agent.id,
    ]);
    console.log(fleetTable([['NAME', 'STATE', 'LAST RUN', 'ID'], ...rows]));
    if (total > agents.length) {
        const count = `${agents.length} of ${total} Agents`;
        console.log(chalk.gray(`\n${count}. See more with --limit and --offset.`));
    }
}

const command = new Command('list')
    .description('List your Agents, what each one does and why one does not work')
    .option('--status <status>', 'Only active, running, paused, error, draft or archived')
    .option('--work <work>', 'Only of this Work: its short name or id')
    .option('--search <text>', 'Only with this text in the name or title')
    .option('--limit <n>', 'How many, at most 200', '50')
    .option('--offset <n>', 'How many to skip');

export const listCommand = addJsonOption(command).action(async (options: ListOptions) => {
    await runPlatformCommand(options, () => listAgents(options), printAgents);
});
