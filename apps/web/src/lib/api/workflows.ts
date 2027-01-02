import 'server-only';
import type { WorkflowGraph } from '@ever-works/contracts';
import { toApiResult } from './api-result';
import { ApiResponseError, serverFetch, serverMutation } from './server-api';
import type {
    WorkflowListResult,
    WorkflowRow,
    WorkflowRunDetail,
    WorkflowRunRow,
    WorkflowRunStatus,
    WorkflowStatus,
} from './workflows.shared';

/** `stepId`: the step the API refused, when it named one. */
export type SaveGraphResult =
    { ok: true } | { ok: false; message: string; code: string | null; stepId: string | null };

function refusedGraph(error: unknown): SaveGraphResult {
    if (!(error instanceof ApiResponseError)) {
        const message = error instanceof Error ? error.message : 'Request failed';
        return { ok: false, message, code: null, stepId: null };
    }
    const stepId = error.details?.stepId;
    return {
        ok: false,
        message: error.message,
        code: error.code ?? null,
        stepId: typeof stepId === 'string' ? stepId : null,
    };
}

/**
 * Saved workflow graphs — server-side client over the EXISTING
 * `/api/workflows` routes. The catalogue adds no workflow backend of its own.
 */
export const workflowsAPI = {
    list(query: { status?: WorkflowStatus; limit?: number; offset?: number } = {}) {
        const params = new URLSearchParams();
        if (query.status) params.set('status', query.status);
        if (query.limit !== undefined) params.set('limit', String(query.limit));
        if (query.offset !== undefined) params.set('offset', String(query.offset));
        const qs = params.toString();
        return toApiResult(() =>
            serverFetch<WorkflowListResult<WorkflowRow>>(`/workflows${qs ? `?${qs}` : ''}`, {
                method: 'GET',
            }),
        );
    },

    get(id: string) {
        return toApiResult(() =>
            serverFetch<WorkflowRow>(`/workflows/${encodeURIComponent(id)}`, { method: 'GET' }),
        );
    },

    listRuns(id: string, query: { limit?: number; offset?: number } = {}) {
        const params = new URLSearchParams();
        if (query.limit !== undefined) params.set('limit', String(query.limit));
        if (query.offset !== undefined) params.set('offset', String(query.offset));
        const qs = params.toString();
        return toApiResult(() =>
            serverFetch<WorkflowListResult<WorkflowRunRow>>(
                `/workflows/${encodeURIComponent(id)}/runs${qs ? `?${qs}` : ''}`,
                { method: 'GET' },
            ),
        );
    },

    getRun(runId: string) {
        return toApiResult(() =>
            serverFetch<WorkflowRunDetail>(`/workflows/runs/${encodeURIComponent(runId)}`, {
                method: 'GET',
            }),
        );
    },

    run(id: string) {
        return toApiResult(() =>
            serverMutation<{ runId: string; status: WorkflowRunStatus }>({
                endpoint: `/workflows/${encodeURIComponent(id)}/run`,
                data: {},
                method: 'POST',
                wrapInData: false,
            }),
        );
    },

    cancelRun(runId: string) {
        return toApiResult(() =>
            serverMutation<WorkflowRunDetail>({
                endpoint: `/workflows/runs/${encodeURIComponent(runId)}/cancel`,
                data: {},
                method: 'POST',
                wrapInData: false,
            }),
        );
    },

    async setGraph(id: string, graph: WorkflowGraph): Promise<SaveGraphResult> {
        try {
            await serverMutation<WorkflowRow>({
                endpoint: `/workflows/${encodeURIComponent(id)}`,
                data: { graph },
                method: 'PATCH',
                wrapInData: false,
            });
            return { ok: true };
        } catch (error) {
            return refusedGraph(error);
        }
    },

    setStatus(id: string, status: WorkflowStatus) {
        return toApiResult(() =>
            serverMutation<WorkflowRow>({
                endpoint: `/workflows/${encodeURIComponent(id)}`,
                data: { status },
                method: 'PATCH',
                wrapInData: false,
            }),
        );
    },
};
