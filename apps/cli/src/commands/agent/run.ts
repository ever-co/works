import { Command } from 'commander';
import chalk from 'chalk';
import type { AgentRun } from '../../services/agent-runs';
import { refusedStatus, runPlatformCommand, toRefusal } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { findAgent, quoteReference, type Agent } from './agents';
import { printFinishedRun, readTimeout, watchRun } from './run-output';

interface RunOptions extends ScriptOptions {
    wait?: boolean;
    timeout?: string;
}

interface StartAnswer {
    outcome: string;
    runId?: string;
    reason?: string;
}

interface AgentRunStart {
    agentId: string;
    runId: string;
    /** How it ended, only with `--wait`. */
    run?: AgentRun;
}

/** Why the platform started nothing although it did not refuse. */
function describeSkip(reason: string | undefined): string {
    if (reason === 'concurrency-limit') {
        return 'As many runs as allowed are going on. Try again when one has ended.';
    }
    return 'Another start of this Agent came first.';
}

async function startAgent(agent: Agent, reference: string): Promise<string> {
    let answer: StartAnswer;
    try {
        answer = await fleetRequest<StartAnswer>({
            method: 'POST',
            path: `/agents/${agent.id}/run-now`,
        });
    } catch (error) {
        const isPaused = refusedStatus(error) === 409 && agent.status === 'paused';
        if (isPaused) {
            const command = `works agent resume ${quoteReference(reference)}`;
            throw toRefusal(error, `Resume it with: ${command}`);
        }
        throw error;
    }
    if (!answer.runId) {
        throw new CommandRefusal('busy', describeSkip(answer.reason), { ...answer });
    }
    return answer.runId;
}

async function runAgent(reference: string, options: RunOptions): Promise<AgentRunStart> {
    const timeoutMs = readTimeout(options.timeout);
    const agent = await findAgent(reference);
    const runId = await startAgent(agent, reference);
    const start: AgentRunStart = { agentId: agent.id, runId };
    if (options.wait) {
        start.run = await watchRun(runId, options, timeoutMs);
    }
    return start;
}

function printStart({ runId, run }: AgentRunStart, reference: string): void {
    if (run) {
        printFinishedRun(run);
        return;
    }
    console.log(chalk.green(`✓ The run ${runId} is started.`));
    console.log(chalk.gray(`Follow it with: works agent follow ${quoteReference(reference)}`));
}

const command = new Command('run')
    .description('Start an Agent now, whatever its schedule says')
    .argument('<agent>', 'Its name or id')
    .option('--wait', 'Follow the run until it ends; exit code 1 when it did not succeed')
    .option('--timeout <minutes>', 'With --wait: stop following after this time (exit code 124)');

export const runCommand = addJsonOption(command).action(
    async (reference: string, options: RunOptions) => {
        await runPlatformCommand(
            options,
            () => runAgent(reference, options),
            (start) => printStart(start, reference),
        );
    },
);
