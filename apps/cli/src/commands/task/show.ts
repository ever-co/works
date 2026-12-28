import { Command } from 'commander';
import chalk from 'chalk';
import type { AgentRun } from '../../services/agent-runs';
import { getApiService } from '../../services/api.service';
import { webAddress } from '../../services/web-address';
import { oneLine, plainText } from '../../utils/plain-text';
import { refusedStatus, runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { loadAgent } from '../agent/agents';
import { describeRunTotals, formatMoney } from '../agent/run-output';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { loadTask, resolveTaskId, type Task } from './tasks';

interface PullRequest {
    prNumber: number | null;
    prUrl: string | null;
    prState: string | null;
    ciState: string | null;
}

interface Message {
    id: string;
    authorType: string;
    authorName?: string | null;
    body: string;
    createdAt: string;
}

interface Named {
    id: string;
    name: string;
}

interface TaskDetail {
    task: Task;
    url: string;
    work: (Named & { slug: string }) | null;
    agent: (Named & { status: string }) | null;
    /** Null when the platform did not give them: only the owner reads them. */
    subtasks: Task[] | null;
    pullRequest: PullRequest | null;
    lastRun: AgentRun | null;
    spend: { totalCents: number; currency: string } | null;
    messages?: Message[];
}

interface ShowOptions extends ScriptOptions {
    messages?: boolean;
}

const MESSAGE_PAGE_SIZE = 200;

/** A part that only the owner may read, or that the platform cannot give right now, stays empty. */
async function orNull<T>(request: Promise<T>): Promise<T | null> {
    try {
        return await request;
    } catch (error) {
        if (refusedStatus(error) === null) {
            throw error;
        }
        return null;
    }
}

async function get<T>(path: string): Promise<T> {
    return fleetRequest<T>({ method: 'GET', path });
}

async function loadWorkName(id: string): Promise<TaskDetail['work']> {
    const { work } = await getApiService().getWork(id);
    return { id: work.id, slug: work.slug, name: work.name };
}

async function loadAgentName(id: string): Promise<TaskDetail['agent']> {
    const agent = await loadAgent(id);
    return { id: agent.id, name: agent.name, status: agent.status };
}

async function loadSubtasks(id: string): Promise<Task[]> {
    const { data } = await get<{ data: Task[] }>(`/tasks/${id}/subtasks`);
    return data;
}

async function loadLastRun(id: string): Promise<AgentRun | null> {
    const { data } = await get<{ data: AgentRun[] }>(`/agents/runs?taskId=${id}&limit=1`);
    return data[0] ?? null;
}

async function loadMessages(id: string): Promise<Message[]> {
    const messages: Message[] = [];
    while (true) {
        const page = `limit=${MESSAGE_PAGE_SIZE}&offset=${messages.length}`;
        const { data } = await get<{ data: Message[] }>(`/tasks/${id}/chat?${page}`);
        messages.push(...data);
        if (data.length < MESSAGE_PAGE_SIZE) {
            return messages;
        }
    }
}

async function partOf<T>(
    id: string | number | null | undefined,
    load: () => Promise<T>,
): Promise<T | null> {
    if (!id) {
        return null;
    }
    return orNull(load());
}

async function loadDetail(reference: string, options: ShowOptions): Promise<TaskDetail> {
    const id = await resolveTaskId(reference);
    const task = await loadTask(id);
    const [work, agent, subtasks, pullRequest, lastRun, spend, url] = await Promise.all([
        partOf(task.workId, () => loadWorkName(task.workId as string)),
        partOf(task.agentId, () => loadAgentName(task.agentId as string)),
        orNull(loadSubtasks(id)),
        partOf(task.prNumber, () => get<PullRequest>(`/tasks/${id}/pr-status`)),
        orNull(loadLastRun(id)),
        orNull(get<TaskDetail['spend']>(`/tasks/${id}/spend`)),
        webAddress(`/tasks/${id}`),
    ]);
    const detail: TaskDetail = {
        task,
        url,
        work,
        agent,
        subtasks,
        pullRequest,
        lastRun,
        spend,
    };
    if (options.messages) {
        detail.messages = await loadMessages(id);
    }
    return detail;
}

function describePullRequest({ pullRequest, task }: TaskDetail): string {
    const known = pullRequest ?? task;
    const parts = [`#${known.prNumber}`, known.prState ?? 'state unknown'];
    if (known.ciState) {
        parts.push(`checks ${known.ciState}`);
    }
    if (known.prUrl) {
        parts.push(known.prUrl);
    }
    return parts.join(' · ');
}

function describeLastRun(run: AgentRun): string {
    const parts = [run.status, describeRunTotals(run), run.id].filter(Boolean);
    return parts.join(' · ');
}

function factsOf(detail: TaskDetail): string[][] {
    const { task, work, agent, lastRun, spend } = detail;
    const facts = [
        ['Status', task.status],
        ['Priority', task.priority],
    ];
    if (work) facts.push(['Work', `${plainText(work.name)} (${work.slug})`]);
    if (agent) facts.push(['Agent', `${plainText(agent.name)} (${agent.status})`]);
    if (task.labels?.length) facts.push(['Labels', oneLine(task.labels.join(', '))]);
    if (task.branchRef) facts.push(['Branch', task.branchRef]);
    if (task.prNumber) facts.push(['Pull request', describePullRequest(detail)]);
    if (lastRun) facts.push(['Last run', describeLastRun(lastRun)]);
    if (spend) facts.push(['Cost so far', formatMoney(spend.totalCents, spend.currency)]);
    facts.push(['Address', detail.url]);
    return facts.map(([name, value]) => [chalk.gray(`${name}:`), value]);
}

/** A colleague may open the Task and still not see these, which must not read as "there are none". */
function missingPartsOf({ task, work, agent, subtasks, spend }: TaskDetail): string[] {
    const parts: [string, boolean][] = [
        ['Work', Boolean(task.workId) && work === null],
        ['Agent', Boolean(task.agentId) && agent === null],
        ['sub-tasks', subtasks === null],
        ['cost', spend === null],
    ];
    return parts.filter(([, isMissing]) => isMissing).map(([name]) => name);
}

function printMissingParts(names: string[]): void {
    if (names.length > 0) {
        console.log(chalk.gray(`\nThe platform did not show you: ${names.join(', ')}.`));
    }
}

function printSubtasks(subtasks: Task[] | null): void {
    if (!subtasks || subtasks.length === 0) {
        return;
    }
    const done = subtasks.filter((task) => task.status === 'done').length;
    console.log(chalk.bold(`\nSub-tasks, ${done} of ${subtasks.length} done`));
    const rows = subtasks.map((task) => [task.slug, task.status, oneLine(task.title)]);
    console.log(fleetTable(rows));
}

function printMessages(messages: Message[]): void {
    console.log(chalk.bold(`\nMessages (${messages.length})`));
    for (const message of messages) {
        const author = plainText(message.authorName ?? message.authorType);
        const time = new Date(message.createdAt).toLocaleString();
        console.log(chalk.cyan(`\n${author}`), chalk.gray(time));
        console.log(plainText(message.body));
    }
}

function printDetail(detail: TaskDetail): void {
    const { task, lastRun } = detail;
    console.log(chalk.bold(`${task.slug}  ${oneLine(task.title, 200)}`));
    console.log(fleetTable(factsOf(detail)));
    if (task.description) {
        console.log(`\n${plainText(task.description)}`);
    }
    printSubtasks(detail.subtasks);
    printMissingParts(missingPartsOf(detail));
    const result = lastRun?.errorMessage ?? lastRun?.summary;
    if (result) {
        console.log(chalk.bold('\nWhat the last run said'));
        console.log(plainText(result));
    }
    if (detail.messages) {
        printMessages(detail.messages);
    }
}

const command = new Command('show')
    .description('Open a Task: its details, sub-tasks, pull request, last run and cost')
    .argument('<task>', 'Its number, like T-12, or its id')
    .option('--messages', 'Also print what was written on the Task');

export const showCommand = addJsonOption(command).action(
    async (reference: string, options: ShowOptions) => {
        await runPlatformCommand(options, () => loadDetail(reference, options), printDetail);
    },
);
