'use server';

import { redirect } from 'next/navigation';
import { agentsAPI, type Agent } from '@/lib/api/agents';
import { ApiResponseError } from '@/lib/api/server-api';
import { taskPeopleAPI } from '@/lib/api/task-people';
import type {
    TaskActorType,
    TaskApprovalDecision,
    TaskPersonToAdd,
    TaskReviewAnswer,
    TaskRole,
} from '@/lib/api/task-people.shared';
import type { OrgUser } from '@/lib/api/teams';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** `code` = the API's own code for the refusal, when it has one. */
export type TaskPeopleResult = { ok: true } | { ok: false; code?: string };
export type PeopleToAddResult = { ok: true; people: TaskPersonToAdd[] } | { ok: false };

/** The most Agents the API answers at once. */
const AGENTS_PAGE = 200;

async function requireUser() {
    // Security: verify session server-side before reading or changing data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
    return user;
}

async function resultOf(change: Promise<unknown>): Promise<TaskPeopleResult> {
    try {
        await change;
        return { ok: true };
    } catch (err) {
        console.error('task people change failed', err);
        const code = err instanceof ApiResponseError ? err.code : undefined;
        return { ok: false, code };
    }
}

export async function addTaskPersonAction(
    taskId: string,
    role: TaskRole,
    type: TaskActorType,
    id: string,
): Promise<TaskPeopleResult> {
    await requireUser();
    return resultOf(taskPeopleAPI.add(taskId, role, type, id));
}

export async function removeTaskPersonAction(
    taskId: string,
    role: TaskRole,
    entryId: string,
): Promise<TaskPeopleResult> {
    await requireUser();
    return resultOf(taskPeopleAPI.remove(taskId, role, entryId));
}

export async function decideTaskApprovalAction(
    taskId: string,
    decision: TaskApprovalDecision,
): Promise<TaskPeopleResult> {
    await requireUser();
    return resultOf(taskPeopleAPI.decide(taskId, decision));
}

export async function answerTaskReviewAction(
    taskId: string,
    answer: TaskReviewAnswer,
): Promise<TaskPeopleResult> {
    await requireUser();
    return resultOf(taskPeopleAPI.answerReview(taskId, answer));
}

export async function retryAgentReviewAction(
    taskId: string,
    reviewId: string,
): Promise<TaskPeopleResult> {
    await requireUser();
    return resultOf(taskPeopleAPI.retryAgentReview(taskId, reviewId));
}

type NamedUser = Pick<OrgUser, 'id' | 'username' | 'displayName' | 'email'>;

/** A Task outside an Organization is personal: its owner is the only person the API accepts. */
async function peopleFor(organizationId: string | null, me: NamedUser): Promise<NamedUser[]> {
    if (!organizationId) return [me];
    return taskPeopleAPI.listOrganizationPeople(organizationId);
}

/** Named as in the list of the Task's people. */
function personToAdd({ id, username, displayName, email }: NamedUser): TaskPersonToAdd {
    const name = displayName?.trim() || username;
    return { type: 'user', id, name, detail: email, username };
}

/** Every Agent of the caller, so that a search never misses one that is further down the list. */
async function allAgents(): Promise<Agent[]> {
    const first = await agentsAPI.list({ limit: AGENTS_PAGE });
    const offsets: number[] = [];
    for (let offset = AGENTS_PAGE; offset < first.meta.total; offset += AGENTS_PAGE) {
        offsets.push(offset);
    }
    const others = await Promise.all(
        offsets.map((offset) => agentsAPI.list({ limit: AGENTS_PAGE, offset })),
    );
    return [first, ...others].flatMap((page) => page.data);
}

/** Who can be given a part in a Task: the people of its Organization and the caller's Agents. */
export async function listPeopleToAddAction(
    organizationId: string | null,
): Promise<PeopleToAddResult> {
    const me = await requireUser();
    try {
        const [people, agents] = await Promise.all([peopleFor(organizationId, me), allAgents()]);
        const usable = agents.filter((agent) => agent.status !== 'archived');
        return {
            ok: true,
            people: [
                ...people.map(personToAdd),
                ...usable.map(({ id, name, title }) => ({
                    type: 'agent' as const,
                    id,
                    name,
                    detail: title ?? null,
                })),
            ],
        };
    } catch (err) {
        console.error('people to add failed', err);
        return { ok: false };
    }
}
