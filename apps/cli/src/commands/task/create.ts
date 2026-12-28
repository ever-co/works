import { Command } from 'commander';
import chalk from 'chalk';
import { webAddress } from '../../services/web-address';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, missingOption, type ScriptOptions } from '../../utils/script-command';
import { readText } from '../../utils/text-option';
import { resolveAgentId } from '../agent/agents';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveWorkId } from '../work/works';
import { readPriority, resolveTaskId, TASK_PRIORITIES, type Task } from './tasks';

interface CreateOptions extends ScriptOptions {
    title?: string;
    description?: string;
    file?: string;
    work?: string;
    agent?: string;
    mission?: string;
    parent?: string;
    priority?: string;
    label?: string[];
}

async function createTask(options: CreateOptions): Promise<Task & { url: string }> {
    const title = options.title?.trim();
    if (!title) {
        throw missingOption('--title', 'Name the Task with --title "<text>".');
    }
    const body: Record<string, unknown> = { title, labels: options.label };
    body.description = readText(options.description, options.file, '--description');
    if (options.priority) {
        body.priority = readPriority(options.priority);
    }
    if (options.work) {
        body.workId = await resolveWorkId(options.work);
    }
    if (options.agent) {
        body.agentId = await resolveAgentId(options.agent);
    }
    if (options.mission) {
        body.missionId = options.mission;
    }
    if (options.parent) {
        body.parentTaskId = await resolveTaskId(options.parent);
    }
    const task = await fleetRequest<Task>({ method: 'POST', path: '/tasks', body });
    return { ...task, url: await webAddress(`/tasks/${task.id}`) };
}

function printCreated(task: Task & { url: string }): void {
    console.log(chalk.green(`✓ ${task.slug} is created: ${oneLine(task.title)}`));
    console.log(task.url);
    console.log(chalk.gray(`Start it with "works task run ${task.slug}".`));
}

const command = new Command('create')
    .description('Write a Task')
    .option('--title <text>', 'What is to be done, at most 200 characters')
    .option('--description <text>', 'The details')
    .option('--file <path>', 'Take the details from this file')
    .option('--work <work>', 'The Work it belongs to: its short name or id')
    .option('--agent <agent>', 'The Agent that does it: its name or id')
    .option('--mission <id>', 'The Mission it belongs to: its id')
    .option('--parent <task>', 'Make it a sub-task of this Task')
    .option('--priority <priority>', TASK_PRIORITIES.join(', '))
    .option('--label <label...>', 'One or more labels');

export const createCommand = addJsonOption(command).action(async (options: CreateOptions) => {
    await runPlatformCommand(options, () => createTask(options), printCreated);
});
