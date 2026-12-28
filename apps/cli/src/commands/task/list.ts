import { Command } from 'commander';
import chalk from 'chalk';
import { readCount, readOffset } from '../../utils/count-option';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { resolveAgentId } from '../agent/agents';
import { fleetTable } from '../fleet/fleet-output';
import { resolveWorkId } from '../work/works';
import {
    loadTasks,
    readList,
    readPriority,
    readStatus,
    TASK_PRIORITIES,
    TASK_STATUSES,
    type Task,
    type TaskPage,
} from './tasks';

const VIEWS = ['mine', 'shared', 'organization'];
const MAX_LIMIT = 200;

interface ListOptions extends ScriptOptions {
    status?: string;
    priority?: string;
    work?: string;
    agent?: string;
    mission?: string;
    search?: string;
    view?: string;
    limit: string;
    offset?: string;
}

function readView(view: string | undefined): string | undefined {
    if (view !== undefined && !VIEWS.includes(view)) {
        throw new CommandRefusal('invalid', `--view: use one of ${VIEWS.join(', ')}.`, {
            option: '--view',
        });
    }
    return view;
}

async function listTasks(options: ListOptions): Promise<TaskPage> {
    const status = readList(options.status, (word) => readStatus('--status', word));
    const priority = readList(options.priority, readPriority);
    const view = readView(options.view);
    const limit = readCount(options.limit, '--limit', MAX_LIMIT);
    const offset = readOffset(options.offset);
    let workId: string | undefined;
    if (options.work) {
        workId = await resolveWorkId(options.work);
    }
    let agentId: string | undefined;
    if (options.agent) {
        agentId = await resolveAgentId(options.agent);
    }
    return loadTasks({
        status,
        priority,
        workId,
        agentId,
        missionId: options.mission,
        search: options.search,
        view,
        limit,
        offset,
        includeRun: true,
    });
}

function describePullRequest(task: Task): string {
    if (!task.prNumber) {
        return '-';
    }
    return `#${task.prNumber} ${task.prState ?? ''}`.trim();
}

function printTasks({ data, meta }: TaskPage): void {
    if (data.length === 0) {
        console.log(chalk.yellow('No Tasks found.'));
        console.log(chalk.gray('Write one with "works task create --title <text>".'));
        return;
    }
    const rows = data.map((task) => [
        task.slug,
        task.status,
        task.priority,
        task.run?.status ?? '-',
        describePullRequest(task),
        oneLine(task.title),
    ]);
    const header = ['TASK', 'STATUS', 'PRIORITY', 'RUN', 'PULL REQUEST', 'TITLE'];
    console.log(fleetTable([header, ...rows]));
    if (meta.total > data.length) {
        const range = `${meta.offset + 1} to ${meta.offset + data.length} of ${meta.total}`;
        console.log(chalk.gray(`\n${range}. See more with --limit and --offset.`));
    }
}

const command = new Command('list')
    .description('List Tasks, the last changed first')
    .option('--status <list>', `Only these, separated by commas: ${TASK_STATUSES.join(', ')}`)
    .option('--priority <list>', `Only these, separated by commas: ${TASK_PRIORITIES.join(', ')}`)
    .option('--work <work>', 'Only of this Work: its short name or id')
    .option('--agent <agent>', 'Only of this Agent: its name or id')
    .option('--mission <id>', 'Only of this Mission: its id')
    .option('--search <text>', 'Only with this text in the number, title or description')
    .option('--view <view>', 'mine (default), shared with you, or all of the organization')
    .option('--limit <n>', 'How many, at most 200', '50')
    .option('--offset <n>', 'How many to skip');

export const listCommand = addJsonOption(command).action(async (options: ListOptions) => {
    await runPlatformCommand(options, () => listTasks(options), printTasks);
});
