'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { workflowsAPI } from '@/lib/api/workflows';
import type { WorkflowRunStatus } from '@/lib/api/workflows.shared';
import { withStepAgents, type StepAgentChoices } from '@/components/catalog/workflow-step-agents';

export type RunWorkflowActionResult =
    | { success: true; runId: string; status: WorkflowRunStatus }
    | { success: false; archived: boolean; error: string };

export type ReactivateWorkflowActionResult = { success: true } | { success: false; error: string };

/** `ended`: the run was over already. `gone`: there is no such run any more. */
export type StopWorkflowRunProblem = 'ended' | 'gone' | 'failed';

export type StopWorkflowRunActionResult =
    | { success: true; stepCount: number }
    | { success: false; problem: StopWorkflowRunProblem; error: string };

/** `code` and `stepId` say what is wrong with the Agent of which step, when that is the reason. */
export type SaveStepAgentsActionResult =
    | { success: true }
    | { success: false; code: string | null; stepId: string | null; error: string };

function stopProblem(status: number): StopWorkflowRunProblem {
    if (status === 409) return 'ended';
    if (status === 404) return 'gone';
    return 'failed';
}

/**
 * Start a saved workflow over the existing `POST /api/workflows/:id/run`.
 * The API records the run and hands it to the job runtime without waiting
 * for the graph, so this returns as soon as the run is queued. A refusal is
 * returned as a result object, never thrown.
 */
export async function runWorkflowAction(workflowId: string): Promise<RunWorkflowActionResult> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const result = await workflowsAPI.run(workflowId);
    if (!result.ok) {
        return { success: false, archived: result.status === 409, error: result.message };
    }
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOWS);
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOW(workflowId));
    return { success: true, runId: result.data.runId, status: result.data.status };
}

/**
 * Stop a waiting or running run over `POST /api/workflows/runs/:runId/cancel`.
 * The steps that are already done stay in the run's trace.
 */
export async function stopWorkflowRunAction(
    workflowId: string,
    runId: string,
): Promise<StopWorkflowRunActionResult> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const result = await workflowsAPI.cancelRun(runId);
    if (!result.ok) {
        return { success: false, problem: stopProblem(result.status), error: result.message };
    }
    revalidatePath(ROUTES.DASHBOARD_CATALOG);
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOWS);
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOW(workflowId));
    return { success: true, stepCount: result.data.stepCount };
}

/** Move an archived workflow back to `active` over the existing `PATCH /api/workflows/:id`. */
export async function reactivateWorkflowAction(
    workflowId: string,
): Promise<ReactivateWorkflowActionResult> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const result = await workflowsAPI.setStatus(workflowId, 'active');
    if (!result.ok) return { success: false, error: result.message };
    revalidatePath(ROUTES.DASHBOARD_CATALOG);
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOWS);
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOW(workflowId));
    return { success: true };
}

/**
 * Give the Agent steps of a saved workflow the Agents a person chose, over the existing
 * `PATCH /api/workflows/:id`. The workflow is read again first, so a change that was made
 * while the page was open is kept.
 */
export async function saveStepAgentsAction(
    workflowId: string,
    choices: StepAgentChoices,
): Promise<SaveStepAgentsActionResult> {
    // Security: verify session server-side before mutating data
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const current = await workflowsAPI.get(workflowId);
    if (!current.ok) {
        return { success: false, code: null, stepId: null, error: current.message };
    }

    const graph = withStepAgents(current.data.graph, choices);
    const saved = await workflowsAPI.setGraph(workflowId, graph);
    if (!saved.ok) {
        return { success: false, code: saved.code, stepId: saved.stepId, error: saved.message };
    }
    revalidatePath(ROUTES.DASHBOARD_CATALOG_WORKFLOW(workflowId));
    return { success: true };
}
