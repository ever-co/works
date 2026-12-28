import 'server-only';
import type { ModelChainEntry, ModelPolicyView } from '@ever-works/contracts';
import { serverFetch } from './server-api';

/**
 * Model policies (AW-16): which model answers, for the whole workspace or for
 * one narrower scope.
 *
 * `serverFetch` sends the active workspace with every call, so what is read
 * and changed here always belongs to the workspace of the page.
 */

export interface WorkspaceModelPolicy {
    /** Null when nothing is set: each provider plugin's own settings answer. */
    policy: ModelPolicyView | null;
    /** Whether the reader may change the workspace's defaults. */
    canManage: boolean;
}

/** An absent field stays as stored, `null` clears it back to the wider scope. */
export interface UpdateModelPolicyPayload {
    primaryModel?: Pick<ModelChainEntry, 'providerPluginId' | 'modelId'> | null;
}

export const modelPoliciesAPI = {
    async workspace(): Promise<WorkspaceModelPolicy> {
        return serverFetch<WorkspaceModelPolicy>('/model-policies/workspace', { method: 'GET' });
    },

    async updateWorkspace(payload: UpdateModelPolicyPayload): Promise<ModelPolicyView> {
        const answer = await serverFetch<{ policy: ModelPolicyView }>('/model-policies/workspace', {
            method: 'PUT',
            body: JSON.stringify(payload),
        });
        return answer.policy;
    },
};
