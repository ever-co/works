import { Command } from 'commander';
import chalk from 'chalk';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveAgentId } from './agents';
import { chooseRunId } from './open-runs';

interface StoppedRun {
    runId: string;
    /** False when the run had already ended. */
    cancelled: boolean;
    previousStatus?: string;
}

async function stopRun(reference: string, runReference: string | undefined): Promise<StoppedRun> {
    const agentId = await resolveAgentId(reference);
    const runId = await chooseRunId(agentId, reference, runReference);
    const answer = await fleetRequest<Omit<StoppedRun, 'runId'>>({
        method: 'POST',
        path: `/agents/${agentId}/runs/${runId}/cancel`,
    });
    return { runId, ...answer };
}

function printStopped({ runId, cancelled, previousStatus }: StoppedRun): void {
    if (cancelled) {
        console.log(chalk.green(`✓ The run ${runId} is stopped.`));
        return;
    }
    console.log(chalk.yellow(`The run ${runId} had already ended (${previousStatus}).`));
}

const command = new Command('stop')
    .description('Stop a run of an Agent now. The Agent itself stays on')
    .argument('<agent>', 'Its name or id')
    .argument('[run]', 'The id of a run (default: the one that goes on)');

export const stopCommand = addJsonOption(command).action(
    async (reference: string, runReference: string | undefined, options: ScriptOptions) => {
        await runPlatformCommand(options, () => stopRun(reference, runReference), printStopped);
    },
);
