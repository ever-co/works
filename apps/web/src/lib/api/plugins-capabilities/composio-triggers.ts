import 'server-only';
import { serverFetch, serverMutation } from '../server-api';

export interface ComposioTrigger {
    id: string;
    toolkitSlug: string;
    triggerSlug: string;
    composioTriggerId: string;
    composioConnectedAccountId: string;
    enabled: boolean;
    deliveriesReceived: number;
    deliveriesRejected: number;
    lastFiredAt?: string | null;
    createdAt: string;
}

export interface CreateComposioTriggerInput {
    toolkitSlug: string;
    triggerSlug: string;
    composioConnectedAccountId: string;
    config?: Record<string, unknown>;
}

export type ComposioTriggerFieldKind =
    'text' | 'integer' | 'number' | 'boolean' | 'choice' | 'list' | 'json';

/** One setting of an event. The names and descriptions come from Composio, in English. */
export interface ComposioTriggerField {
    name: string;
    label: string;
    description?: string;
    kind: ComposioTriggerFieldKind;
    required: boolean;
    choices?: Array<string | number>;
    defaultValue?: string | number | boolean | string[];
}

/** An event of a toolkit that a trigger can wait for. */
export interface ComposioTriggerType {
    slug: string;
    name: string;
    description?: string;
    needsWebhookSetup: boolean;
    fields: ComposioTriggerField[];
}

export const composioTriggersAPI = {
    list: async (): Promise<ComposioTrigger[]> => {
        const response = await serverFetch<{ items: ComposioTrigger[] }>(
            '/plugins/composio/triggers',
        );
        return response.items ?? [];
    },

    listTypes: async (toolkitSlug: string): Promise<ComposioTriggerType[]> => {
        const response = await serverFetch<{ items: ComposioTriggerType[] }>(
            `/plugins/composio/trigger-types?toolkit=${encodeURIComponent(toolkitSlug)}`,
        );
        return response.items ?? [];
    },

    create: async (input: CreateComposioTriggerInput): Promise<ComposioTrigger> => {
        return serverMutation<ComposioTrigger>({
            endpoint: '/plugins/composio/triggers',
            data: input,
            method: 'POST',
            wrapInData: false,
        });
    },

    remove: async (id: string): Promise<void> => {
        await serverMutation<void>({
            endpoint: `/plugins/composio/triggers/${id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};
