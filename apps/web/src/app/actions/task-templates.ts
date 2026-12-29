'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { taskTemplatesAPI } from '@/lib/api/task-templates';
import { ApiResponseError } from '@/lib/api/server-api';
import { listAgentOptionsAction } from '@/app/actions/agents';
import type {
    InstantiateTemplateInput,
    ReadStepAgentsResult,
    RefusedStepAgent,
    SaveTaskTemplateInput,
    SaveTaskTemplateResult,
    TaskTemplatePlace,
    TaskTemplateRow,
    TaskTemplateStepRefusal,
} from '@/lib/api/task-templates.shared';
import type { Task } from '@/lib/api/tasks';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { freeWorkflowSlug } from '@/lib/tasks/workflow-template-draft.shared';

/**
 * Tasks upgrades — workflow Task Template actions. Listing seeds the
 * default "Compound Engineering Workflow" server-side on first call.
 */
export async function listTaskTemplatesAction(): Promise<TaskTemplateRow[]> {
    // Security: verify session server-side before reading data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const { data } = await taskTemplatesAPI.list();
    return data;
}

/** Who does which step of the workflows in this place, and the Agents to choose others from. */
export async function readStepAgentsAction(
    place: TaskTemplatePlace,
    mostAgents: number,
): Promise<ReadStepAgentsResult> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    try {
        const [stepAgents, agents] = await Promise.all([
            taskTemplatesAPI.stepAgents(place),
            listAgentOptionsAction(mostAgents),
        ]);
        return { success: true, templates: stepAgents.data, agents };
    } catch (error) {
        console.error('Failed to read the Agents of the workflow steps:', error);
        return { success: false };
    }
}

/**
 * Expand a template into a parent Task + one sub-task per step
 * (dependencies as blockers, per-step agents as assignees, approval
 * gates as approvers) — one transaction server-side.
 * An Agent that can't be used any more comes back as a value, as in {@link savedOrRefused}.
 */
export async function instantiateTaskTemplateAction(
    templateId: string,
    input: InstantiateTemplateInput,
): Promise<{ parentTask: Task; subtasks: Task[] } | RefusedStepAgent> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    try {
        const result = await taskTemplatesAPI.instantiate(templateId, input);
        revalidatePath('/tasks');
        return result;
    } catch (error) {
        const refusal = stepRefusalOf(error);
        if (refusal?.reason !== 'agent') throw error;
        return { refusedStep: refusal.step };
    }
}

const STEP_REFUSALS: Record<string, TaskTemplateStepRefusal> = {
    task_template_step_agent: 'agent',
    task_template_step_work: 'work',
    task_template_step_repository: 'repositories',
};

function stepRefusalOf(error: unknown): { reason: TaskTemplateStepRefusal; step: number } | null {
    if (!(error instanceof ApiResponseError)) return null;
    const reason = STEP_REFUSALS[error.code ?? ''];
    const step = error.details?.step;
    if (!reason || typeof step !== 'number') return null;
    return { reason, step };
}

/**
 * Saves a template. A refusal of one step comes back as a value, because the text of a thrown
 * error doesn't reach the page in a production build.
 */
async function savedOrRefused(
    save: () => Promise<TaskTemplateRow>,
): Promise<SaveTaskTemplateResult> {
    try {
        const template = await save();
        revalidatePath('/tasks/templates');
        return { success: true, template };
    } catch (error) {
        const refusal = stepRefusalOf(error);
        if (!refusal) throw error;
        return { success: false, ...refusal };
    }
}

export async function createTaskTemplateAction(
    input: SaveTaskTemplateInput,
): Promise<SaveTaskTemplateResult> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    // Two templates may share a name, their slugs may not, and a name in another alphabet has none.
    const { data: existing } = await taskTemplatesAPI.list();
    const slug = freeWorkflowSlug(
        input.name,
        existing.map((template) => template.slug),
    );
    return savedOrRefused(() => taskTemplatesAPI.create({ ...input, slug }));
}

export async function updateTaskTemplateAction(
    templateId: string,
    input: SaveTaskTemplateInput,
): Promise<SaveTaskTemplateResult> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    return savedOrRefused(() => taskTemplatesAPI.update(templateId, input));
}

export async function deleteTaskTemplateAction(templateId: string): Promise<{ deleted: true }> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const res = await taskTemplatesAPI.remove(templateId);
    revalidatePath('/tasks/templates');
    return res;
}
