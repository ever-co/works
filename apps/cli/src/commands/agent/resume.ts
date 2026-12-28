import { Command } from 'commander';
import chalk from 'chalk';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveAgentId, type Agent } from './agents';
import { countRuns } from './run-output';

interface ResumedAgent extends Agent {
    releasedCount?: number;
}

async function resumeAgent(reference: string): Promise<ResumedAgent> {
    const agentId = await resolveAgentId(reference);
    return fleetRequest<ResumedAgent>({ method: 'POST', path: `/agents/${agentId}/resume` });
}

function printResumed(agent: ResumedAgent): void {
    console.log(chalk.green(`✓ ${plainText(agent.name)} works again.`));
    if (agent.releasedCount) {
        console.log(chalk.gray(`Held back until now: ${countRuns(agent.releasedCount)}.`));
    }
}

const command = new Command('resume')
    .description('Let a paused Agent work again, the runs held back first')
    .argument('<agent>', 'Its name or id');

export const resumeCommand = addJsonOption(command).action(
    async (reference: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => resumeAgent(reference), printResumed);
    },
);
