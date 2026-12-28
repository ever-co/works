import type { AgentRun } from '../../services/agent-runs';
import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest, type FleetCliRequest } from '../fleet/fleet-client';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';

export const TASK_STATUSES = [
    'backlog',
    'todo',
    'in_progress',
    'in_review',
    'blocked',
    'done',
    'cancelled',
] as const;
export const TASK_PRIORITIES = ['p0', 'p1', 'p2', 'p3', 'p4'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

/** What the commands read of a Task. */
export interface Task {
    id: string;
    slug: string;
    title: string;
    description?: string | null;
    status: TaskStatus;
    priority: (typeof TASK_PRIORITIES)[number];
    labels?: string[] | null;
    workId?: string | null;
    missionId?: string | null;
    agentId?: string | null;
    parentTaskId?: string | null;
    branchRef?: string | null;
    prNumber?: number | null;
    prUrl?: string | null;
    prState?: string | null;
    ciState?: string | null;
    updatedAt: string;
    /** The newest run, only in a list that asked for it. */
    run?: Pick<AgentRun, 'id' | 'status' | 'currentActivity' | 'costCents'> | null;
}

export interface TaskPage {
    data: Task[];
    meta: { total: number; limit: number; offset: number };
}

const PAGE_SIZE = 200;
const TASK_NUMBER = /^(?:t-)?(\d+)$/i;

export async function loadTasks(query: FleetCliRequest['query']): Promise<TaskPage> {
    return fleetRequest<TaskPage>({ method: 'GET', path: '/tasks', query });
}

export async function loadTask(id: string): Promise<Task> {
    return fleetRequest<Task>({ method: 'GET', path: `/tasks/${id}` });
}

/**
 * The API opens a Task by its id only, so a number goes through the search of the list. The
 * search also finds T-120 for T-12, which is why every page is read until the number matches.
 */
async function findByNumber(slug: string): Promise<Task | null> {
    let offset = 0;
    while (true) {
        const page = await loadTasks({
            search: slug,
            includeHidden: true,
            limit: PAGE_SIZE,
            offset,
        });
        const match = page.data.find((task) => task.slug === slug);
        if (match) {
            return match;
        }
        if (page.data.length === 0) {
            return null;
        }
        offset += PAGE_SIZE;
    }
}

/** The Task a person names on the command line: `T-12`, `12`, or its id. */
export async function resolveTaskId(reference: string): Promise<string> {
    const name = reference.trim();
    if (FLEET_CLI_UUID.test(name)) {
        return name;
    }
    const number = TASK_NUMBER.exec(name)?.[1];
    if (!number) {
        throw new CommandRefusal(
            'invalid',
            `"${reference}" is not a Task. Use its number, like T-12, or its id.`,
            { option: '<task>' },
        );
    }
    const slug = `T-${Number(number)}`;
    const task = await findByNumber(slug);
    if (!task) {
        throw new CommandRefusal(
            'not_found',
            `You have no Task ${slug} here. "works task list" shows your Tasks. For a Task of somebody else, use its id.`,
        );
    }
    return task.id;
}

/** `In Review`, `in-review` and `in_review` are the same word on a command line. */
function normalize(value: string): string {
    return value
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
}

function readWord<T extends string>(option: string, value: string, known: readonly T[]): T {
    const word = normalize(value);
    const match = known.find((candidate) => candidate === word);
    if (!match) {
        throw new CommandRefusal(
            'invalid',
            `${option}: "${value}" is not one of ${known.join(', ')}.`,
            { option },
        );
    }
    return match;
}

export function readStatus(option: string, value: string): TaskStatus {
    return readWord(option, value, TASK_STATUSES);
}

export function readPriority(value: string): Task['priority'] {
    return readWord('--priority', value, TASK_PRIORITIES);
}

/** `todo,in-review` as the API reads it. */
export function readList(
    value: string | undefined,
    read: (word: string) => string,
): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    const words = value.split(',').filter((word) => word.trim() !== '');
    return words.map(read).join(',');
}
