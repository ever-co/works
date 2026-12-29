import { Command } from 'commander';
import chalk from 'chalk';
import type { AgentRun } from '../../services/agent-runs';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { resolveAgentId } from '../agent/agents';
import { describeWaiting, printFinishedRun, readTimeout, watchRun } from '../agent/run-output';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveTaskId } from './tasks';

interface RunOptions extends ScriptOptions {
    agent?: string;
    wait?: boolean;
    timeout?: string;
}

interface StartedRun {
    taskId: string;
    agentId: string;
    runId: string | null;
    dispatched: boolean;
    parked: boolean;
    queuedReason?: string;
    error?: string;
}

interface TaskRun {
    started: StartedRun;
    /** How it ended, only with `--wait`. */
    run?: AgentRun;
}

async function startRun(reference: string, options: RunOptions): Promise<StartedRun> {
    const taskId = await resolveTaskId(reference);
    const body: Record<string, unknown> = {};
    if (options.agent) {
        body.agentId = await resolveAgentId(options.agent);
    }
    const started = await fleetRequest<StartedRun>({
        method: 'POST',
        path: `/tasks/${taskId}/run`,
        body,
    });
    const isRefused = !started.dispatched && !started.parked;
    if (isRefused) {
        const reason = started.error ?? 'no reason given';
        throw new CommandRefusal('operation_failed', `The run did not start: ${reason}.`, {
            started,
        });
    }
    return started;
}

async function runTask(reference: string, options: RunOptions): Promise<TaskRun> {
    const timeoutMs = readTimeout(options.timeout);
    const started = await startRun(reference, options);
    if (!options.wait || !started.runId) {
        return { started };
    }
    return { started, run: await watchRun(started.runId, options, timeoutMs) };
}

function printRun({ started, run }: TaskRun, reference: string): void {
    if (run) {
        printFinishedRun(run);
        return;
    }
    const waiting = describeWaiting(started.queuedReason);
    if (waiting) {
        console.log(chalk.yellow(`The run ${started.runId} waits: ${waiting}.`));
    } else {
        console.log(chalk.green(`✓ The run ${started.runId} is started.`));
    }
    console.log(chalk.gray(`See what comes of it with "works task show ${reference}".`));
}

const command = new Command('run')
    .description('Start the Agent of a Task now')
    .argument('<task>', 'Its number, like T-12, or its id')
    .option('--agent <agent>', 'Which Agent, when the Task has several or none: its name or id')
    .option('--wait', 'Follow the run until it ends; exit code 1 when it did not succeed')
    .option('--timeout <minutes>', 'With --wait: stop following after this time (exit code 124)');

export const runCommand = addJsonOption(command).action(
    async (reference: string, options: RunOptions) => {
        await runPlatformCommand(
            options,
            () => runTask(reference, options),
            (data) => printRun(data, reference),
        );
    },
);
