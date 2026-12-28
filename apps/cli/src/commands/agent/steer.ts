import { Command } from 'commander';
import chalk from 'chalk';
import { runPlatformCommand, toRefusal } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { quoteReference, resolveAgentId } from './agents';
import { chooseRunId } from './open-runs';

interface SteerOptions extends ScriptOptions {
    run?: string;
}

interface SteerAnswer {
    dispatched: 'injected' | 'new-run';
    runId: string;
    queuedCount?: number;
}

async function steerRun(
    reference: string,
    message: string,
    options: SteerOptions,
): Promise<SteerAnswer> {
    const agentId = await resolveAgentId(reference);
    const runId = await chooseRunId(agentId, reference, options.run);
    const answer = await fleetRequest<SteerAnswer>({
        method: 'POST',
        path: `/agents/${agentId}/runs/${runId}/steer`,
        body: { message },
    });
    if (answer.dispatched === 'new-run') {
        const refusal = new CommandRefusal(
            'operation_failed',
            'This run has already ended, so nobody read the message.',
            { ...answer },
        );
        throw toRefusal(
            refusal,
            `Start a new run with: works agent run ${quoteReference(reference)}`,
        );
    }
    return answer;
}

const command = new Command('steer')
    .description('Tell an Agent something while it works')
    .argument('<agent>', 'Its name or id')
    .argument('<text>', 'What it should know or do differently, in quotes')
    .option('--run <id>', 'Which run (default: the one that goes on)');

export const steerCommand = addJsonOption(command).action(
    async (reference: string, message: string, options: SteerOptions) => {
        await runPlatformCommand(
            options,
            () => steerRun(reference, message, options),
            () => console.log(chalk.green('✓ The Agent reads it before its next step.')),
        );
    },
);
