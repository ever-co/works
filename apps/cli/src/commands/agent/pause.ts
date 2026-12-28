import { Command } from 'commander';
import chalk from 'chalk';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveAgentId, type Agent } from './agents';
import { countRuns } from './run-output';

interface PauseOptions extends ScriptOptions {
    note?: string;
    stopRuns?: boolean;
}

interface PausedAgent extends Agent {
    alreadyPaused?: boolean;
    inFlightCount?: number;
}

async function pauseAgent(reference: string, options: PauseOptions): Promise<PausedAgent> {
    const agentId = await resolveAgentId(reference);
    return fleetRequest<PausedAgent>({
        method: 'POST',
        path: `/agents/${agentId}/pause`,
        body: { note: options.note, stopInFlight: options.stopRuns },
    });
}

function printPaused(agent: PausedAgent, options: PauseOptions): void {
    const name = plainText(agent.name);
    if (agent.alreadyPaused) {
        console.log(chalk.yellow(`${name} was already paused.`));
        if (options.note) {
            console.log(chalk.yellow('Your note is not saved: the one of the first pause stays.'));
        }
    } else {
        console.log(chalk.green(`✓ ${name} is paused and takes no new work.`));
    }
    if (!agent.inFlightCount) {
        return;
    }
    const open = countRuns(agent.inFlightCount);
    if (options.stopRuns) {
        console.log(chalk.gray(`Asked to stop: ${open}.`));
        return;
    }
    console.log(chalk.yellow(`Still to finish: ${open}. Stop one with "works agent stop".`));
}

const command = new Command('pause')
    .description('Pause an Agent: it takes no new work until you resume it')
    .argument('<agent>', 'Its name or id')
    .option('--note <text>', 'Why, for everybody who sees the Agent')
    .option('--stop-runs', 'Also ask the runs that go on to stop');

export const pauseCommand = addJsonOption(command).action(
    async (reference: string, options: PauseOptions) => {
        await runPlatformCommand(
            options,
            () => pauseAgent(reference, options),
            (agent) => printPaused(agent, options),
        );
    },
);
