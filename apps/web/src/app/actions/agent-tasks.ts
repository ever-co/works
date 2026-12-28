'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { agentsAPI, type Agent } from '@/lib/api/agents';
import { ApiResponseError } from '@/lib/api/server-api';
import { tasksAPI, type TaskStatus } from '@/lib/api/tasks';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

const OPEN_STATUSES: TaskStatus[] = ['backlog', 'todo', 'in_progress', 'in_review', 'blocked'];
const OPEN_TASKS_LIMIT = 20;
const TITLE_MAX_LENGTH = 200;
const PAUSED_REASON = 'agent-paused';
const TOO_MANY_RUNS_REASON = 'concurrency-limit';

export interface OpenTask {
    id: string;
    slug: string;
    title: string;
    status: TaskStatus;
}

/** `hasMore`: the list stops before the last open Task, a search finds the others. */
export type OpenTasksResult = { ok: true; tasks: OpenTask[]; hasMore: boolean } | { ok: false };

export type TaskChoice = { taskId: string } | { title: string };

export interface AssignedTask {
    id: string;
    title: string;
}

/** What the Agent does with the Task it now has. */
export type AssignedTaskStart =
    'started' | 'waitsForResume' | 'waitsForPlace' | 'waits' | 'notStarted';

export type AssignTaskRefusal = 'notFound' | 'createFailed' | 'createdNotAssigned' | 'failed';

export type AssignTaskToAgentResult =
    | { ok: true; task: AssignedTask; start: AssignedTaskStart }
    // `created` is the Task a retry has to use, so that it is not created twice.
    | { ok: false; reason: AssignTaskRefusal; created?: OpenTask };

async function ensureAuth() {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
}

export async function searchOpenTasksAction(search: string): Promise<OpenTasksResult> {
    await ensureAuth();
    const term = search.trim();
    try {
        const page = await tasksAPI.list({
            status: OPEN_STATUSES,
            limit: OPEN_TASKS_LIMIT,
            ...(term ? { search: term } : {}),
        });
        // A repeating Task is a template: its copies are what an Agent works on.
        const assignable = page.data.filter((task) => !task.isRecurring);
        return {
            ok: true,
            tasks: assignable.map(({ id, slug, title, status }) => ({ id, slug, title, status })),
            hasMore: page.meta.total > page.data.length,
        };
    } catch {
        return { ok: false };
    }
}

export async function assignTaskToAgentAction(
    agentId: string,
    choice: TaskChoice,
): Promise<AssignTaskToAgentResult> {
    await ensureAuth();
    if ('taskId' in choice) return assignExistingTask(agentId, choice.taskId);
    return assignNewTask(agentId, choice.title);
}

async function assignExistingTask(
    agentId: string,
    taskId: string,
): Promise<AssignTaskToAgentResult> {
    try {
        const task = await tasksAPI.get(taskId);
        if (!task) return { ok: false, reason: 'notFound' };
        await addAssignee(task.id, agentId);
        return assigned(agentId, task);
    } catch {
        return { ok: false, reason: 'failed' };
    }
}

async function assignNewTask(agentId: string, title: string): Promise<AssignTaskToAgentResult> {
    const task = await createTaskFor(agentId, title);
    if (!task) return { ok: false, reason: 'createFailed' };
    try {
        await addAssignee(task.id, agentId);
    } catch {
        return { ok: false, reason: 'createdNotAssigned', created: task };
    }
    return assigned(agentId, task);
}

async function createTaskFor(agentId: string, title: string): Promise<OpenTask | null> {
    const taskTitle = title.trim().slice(0, TITLE_MAX_LENGTH);
    if (!taskTitle) return null;
    try {
        const agent = await agentsAPI.get(agentId);
        if (!agent) return null;
        const task = await tasksAPI.create({ title: taskTitle, ...ownerOf(agent) });
        return { id: task.id, slug: task.slug, title: task.title, status: task.status };
    } catch {
        return null;
    }
}

/** A Task for the Agent of a Mission, Idea or Work belongs there too. */
function ownerOf(agent: Agent): { missionId?: string; ideaId?: string; workId?: string } {
    if (agent.scope === 'mission' && agent.missionId) return { missionId: agent.missionId };
    if (agent.scope === 'idea' && agent.ideaId) return { ideaId: agent.ideaId };
    if (agent.scope === 'work' && agent.workId) return { workId: agent.workId };
    return {};
}

async function addAssignee(taskId: string, agentId: string): Promise<void> {
    try {
        await tasksAPI.addAgentAssignee(taskId, agentId);
    } catch (error) {
        const isAssignedAlready = error instanceof ApiResponseError && error.statusCode === 409;
        if (!isAssignedAlready) throw error;
    }
}

async function assigned(agentId: string, task: AssignedTask): Promise<AssignTaskToAgentResult> {
    const start = await startRun(agentId, task.id);
    revalidatePath('/tasks');
    revalidatePath(`/tasks/${task.id}`);
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, task: { id: task.id, title: task.title }, start };
}

async function startRun(agentId: string, taskId: string): Promise<AssignedTaskStart> {
    try {
        const run = await agentsAPI.assignTask(agentId, taskId);
        if (!run.queued) return 'started';
        if (run.queuedReason === PAUSED_REASON) return 'waitsForResume';
        if (run.queuedReason === TOO_MANY_RUNS_REASON) return 'waitsForPlace';
        return 'waits';
    } catch {
        return 'notStarted';
    }
}
