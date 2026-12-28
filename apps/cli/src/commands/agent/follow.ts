import { Command } from 'commander';
import type { AgentRun } from '../../services/agent-runs';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { resolveAgentId } from './agents';
import { chooseRunId } from './open-runs';
import { printFinishedRun, readTimeout, watchRun } from './run-output';

interface FollowOptions extends ScriptOptions {
    timeout?: string;
}

async function followAgent(
    reference: string,
    runReference: string | undefined,
    options: FollowOptions,
): Promise<AgentRun> {
    const timeoutMs = readTimeout(options.timeout);
    const agentId = await resolveAgentId(reference);
    const runId = await chooseRunId(agentId, reference, runReference);
    return watchRun(runId, options, timeoutMs);
}

const command = new Command('follow')
    .description('Print what a run does until it ends; exit code 1 when it did not succeed')
    .argument('<agent>', 'Its name or id')
    .argument('[run]', 'The id of a run (default: the one that goes on)')
    .option('--timeout <minutes>', 'Stop following after this time (exit code 124)');

export const followCommand = addJsonOption(command).action(
    async (reference: string, runReference: string | undefined, options: FollowOptions) => {
        await runPlatformCommand(
            options,
            () => followAgent(reference, runReference, options),
            printFinishedRun,
        );
    },
);
