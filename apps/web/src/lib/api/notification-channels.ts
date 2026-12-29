import 'server-only';
import { serverFetch, serverMutation } from './server-api';

/**
 * EW-663 / EW-679 — server-side API client for notification channels.
 */

/** One attempt to deliver a message. `error` never holds the address or a token. */
export interface NotificationChannelDelivery {
    id: string;
    status: 'pending' | 'delivered' | 'failed' | 'retrying' | 'dropped';
    error: string | null;
    createdAt: string;
}

export interface NotificationChannel {
    id: string;
    userId: string;
    pluginId: string;
    name: string;
    targetConfig: Record<string, unknown>;
    verified: boolean;
    disabledAt: string | null;
    createdAt: string;
    updatedAt: string;
    /** Only in the list of the settings page (`includeDisabled`). */
    lastDelivery?: NotificationChannelDelivery | null;
}

export interface CreateChannelDto {
    pluginId: string;
    name: string;
    targetConfig: Record<string, unknown>;
}

export type UpdateChannelDto = Partial<CreateChannelDto> & { disabled?: boolean };

export interface NotificationChannelTestAnswer {
    status: string;
    error?: string;
    providerMessageId?: string;
    /** Whether the channel carries the "Verified" mark after the test. */
    verified?: boolean;
}

export const notificationChannelsAPI = {
    /** Active channels. `includeDisabled` adds the paused ones and the last delivery of each. */
    list: async (options: { includeDisabled?: boolean } = {}) => {
        let endpoint = '/notification-channels';
        if (options.includeDisabled) endpoint = `${endpoint}?includeDisabled=true`;
        const data = await serverFetch<{ channels: NotificationChannel[] }>(endpoint);
        return data.channels;
    },
    deliveries: async (id: string) => {
        const data = await serverFetch<{ deliveries: NotificationChannelDelivery[] }>(
            `/notification-channels/${encodeURIComponent(id)}/deliveries`,
        );
        return data.deliveries;
    },
    create: async (input: CreateChannelDto) => {
        const data = await serverMutation<{ channel: NotificationChannel }>({
            method: 'POST',
            endpoint: '/notification-channels',
            data: input,
            wrapInData: false,
        });
        return data.channel;
    },
    update: async (id: string, input: UpdateChannelDto) => {
        const data = await serverMutation<{ channel: NotificationChannel }>({
            method: 'PATCH',
            endpoint: `/notification-channels/${id}`,
            data: input,
            wrapInData: false,
        });
        return data.channel;
    },
    remove: async (id: string) => {
        await serverMutation<void>({
            method: 'DELETE',
            endpoint: `/notification-channels/${id}`,
            data: {},
            wrapInData: false,
        });
    },
    sendTest: async (id: string) => {
        return serverMutation<NotificationChannelTestAnswer>({
            method: 'POST',
            endpoint: `/notification-channels/${id}/test`,
            data: {},
            wrapInData: false,
            changesNothing: true,
        });
    },
};
