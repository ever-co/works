import { Command } from 'commander';
import chalk from 'chalk';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { readStatus, resolveTaskId, TASK_STATUSES, type Task } from './tasks';

async function moveTask(reference: string, status: string): Promise<Task> {
    const to = readStatus('<status>', status);
    const id = await resolveTaskId(reference);
    return fleetRequest<Task>({ method: 'POST', path: `/tasks/${id}/transition`, body: { to } });
}

const command = new Command('move')
    .description('Give a Task another status. "in_progress" starts its Agents')
    .argument('<task>', 'Its number, like T-12, or its id')
    .argument('<status>', TASK_STATUSES.join(', '));

export const moveCommand = addJsonOption(command).action(
    async (reference: string, status: string, options: ScriptOptions) => {
        await runPlatformCommand(
            options,
            () => moveTask(reference, status),
            (task) => console.log(chalk.green(`✓ ${task.slug} is now ${task.status}.`)),
        );
    },
);
