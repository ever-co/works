import 'server-only';
import type { ModelAccountView, ModelProviderView } from '@ever-works/contracts';
import { serverFetch } from './server-api';

/**
 * Model accounts (AW-16): a workspace's accounts per AI provider.
 *
 * `serverFetch` sends the active workspace with every call, so the lists and
 * the changes below always belong to the workspace of the page. A credential
 * only ever travels to the API: no answer carries one back.
 */

export interface ModelAccountList {
    accounts: ModelAccountView[];
    /** Whether the reader may change the accounts of this workspace. */
    canManage: boolean;
}

export type ModelAccountPosition = 'first' | 'last';

export interface CreateModelAccountPayload {
    providerPluginId: string;
    label: string;
    credentials: Record<string, string>;
    position: ModelAccountPosition;
    /** Save the key although the provider could not check it. A refused key is never saved. */
    saveUnchecked?: boolean;
}

export interface ReplaceModelAccountKeyPayload {
    credentials: Record<string, string>;
    saveUnchecked?: boolean;
}

export interface UpdateModelAccountPayload {
    label?: string;
    /** `false` pauses the account, `true` resumes it. */
    enabled?: boolean;
}

export interface ReorderModelAccountsPayload {
    providerPluginId: string;
    orderedIds: string[];
    /** The order on the person's screen: the API refuses the change when it is no longer true. */
    expectedOrder: string[];
}

interface AccountAnswer {
    account: ModelAccountView;
}

export const modelAccountsAPI = {
    async list(): Promise<ModelAccountList> {
        return serverFetch<ModelAccountList>('/model-accounts', { method: 'GET' });
    },

    async providers(): Promise<ModelProviderView[]> {
        const answer = await serverFetch<{ providers: ModelProviderView[] }>(
            '/model-accounts/providers',
            { method: 'GET' },
        );
        return answer.providers;
    },

    async create(payload: CreateModelAccountPayload): Promise<ModelAccountView> {
        const answer = await serverFetch<AccountAnswer>('/model-accounts', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        return answer.account;
    },

    async update(id: string, payload: UpdateModelAccountPayload): Promise<ModelAccountView> {
        const answer = await serverFetch<AccountAnswer>(accountPath(id), {
            method: 'PATCH',
            body: JSON.stringify(payload),
        });
        return answer.account;
    },

    async replaceCredentials(
        id: string,
        payload: ReplaceModelAccountKeyPayload,
    ): Promise<ModelAccountView> {
        const answer = await serverFetch<AccountAnswer>(`${accountPath(id)}/credentials`, {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        return answer.account;
    },

    async check(id: string): Promise<ModelAccountView> {
        const answer = await serverFetch<AccountAnswer>(`${accountPath(id)}/check`, {
            method: 'POST',
            changesNothing: true,
        });
        return answer.account;
    },

    async reorder(payload: ReorderModelAccountsPayload): Promise<ModelAccountView[]> {
        const answer = await serverFetch<{ accounts: ModelAccountView[] }>(
            '/model-accounts/reorder',
            { method: 'POST', body: JSON.stringify(payload) },
        );
        return answer.accounts;
    },

    async remove(id: string): Promise<void> {
        await serverFetch<unknown>(accountPath(id), { method: 'DELETE' });
    },
};

function accountPath(id: string): string {
    return `/model-accounts/${encodeURIComponent(id)}`;
}
