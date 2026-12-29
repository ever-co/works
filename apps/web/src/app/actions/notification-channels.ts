'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import {
    notificationChannelsAPI,
    type NotificationChannel,
    type NotificationChannelDelivery,
    type CreateChannelDto,
    type UpdateChannelDto,
} from '@/lib/api/notification-channels';

/**
 * Security: defense-in-depth auth gate for these mutating server actions,
 * mirroring `app/actions/api-keys.ts` and the `ensureAuth()` helper in
 * `app/actions/account-transfer.ts`. The downstream API enforces auth + per-
 * object ownership, but gating at the Next.js layer fails closed if header
 * forwarding/middleware is ever misconfigured and avoids proxying an
 * unauthenticated caller's mutation verbatim. Behaviour is unchanged for
 * authenticated users; an unauthenticated caller is redirected to login.
 */
async function ensureAuth(): Promise<void> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

/**
 * Revalidate cached server components that render channel state (e.g. the
 * channels settings page + any layout that counts channels) after a
 * create/delete. Mirrors the `revalidatePath` calls in
 * `app/actions/notifications.ts`. `'layout'` scope invalidates nested
 * routes too, which covers the locale-prefixed dashboard tree.
 */
function revalidateChannels(): void {
    revalidatePath('/', 'layout');
}

export interface ChannelMutationResult {
    success: boolean;
    channel?: NotificationChannel;
    error?: string;
}

export interface ChannelDeliveriesResult {
    success: boolean;
    deliveries?: NotificationChannelDelivery[];
    error?: string;
}

export interface ChannelTestResult {
    success: boolean;
    status?: string;
    providerMessageId?: string;
    /** Whether the channel carries the "Verified" mark now. Left out when the API did not answer. */
    verified?: boolean;
    error?: string;
}

/** What the API said went wrong. Left out when it said nothing: the page then shows its own text. */
function apiErrorText(error: unknown): string | undefined {
    if (error instanceof Error) return error.message;
    return undefined;
}

/**
 * The names of the person's channels of one provider. Only the names: the full
 * record carries the webhook address. Empty when the list cannot be read.
 */
export async function listNotificationChannelNames(pluginId: string): Promise<string[]> {
    await ensureAuth();
    try {
        const channels = await notificationChannelsAPI.list();
        return channels
            .filter((channel) => channel.pluginId === pluginId)
            .map((channel) => channel.name);
    } catch {
        return [];
    }
}

/** Create a notification channel (Add-channel wizard submit). */
export async function createNotificationChannel(
    input: CreateChannelDto,
): Promise<ChannelMutationResult> {
    await ensureAuth();
    try {
        const channel = await notificationChannelsAPI.create(input);
        revalidateChannels();
        return { success: true, channel };
    } catch (error) {
        return {
            success: false,
            error: apiErrorText(error),
        };
    }
}

/** What a person changed in the edit form. `details` holds only the changed fields. */
export interface ChannelEdit {
    name?: string;
    details?: Record<string, string>;
}

/**
 * The API replaces the details as a whole, and the page may be older than what is saved. So the
 * changed fields go into the details of now: a token replaced in another tab stays.
 */
async function savedDetailsWith(
    id: string,
    changed: Record<string, string>,
): Promise<Record<string, unknown>> {
    const channels = await notificationChannelsAPI.list({ includeDisabled: true });
    const saved = channels.find((channel) => channel.id === id);
    return { ...saved?.targetConfig, ...changed };
}

/** Change the name or the delivery details of a channel. */
export async function editNotificationChannel(
    id: string,
    edit: ChannelEdit,
): Promise<ChannelMutationResult> {
    await ensureAuth();
    try {
        const input: UpdateChannelDto = {};
        if (edit.name) input.name = edit.name;
        if (edit.details) input.targetConfig = await savedDetailsWith(id, edit.details);
        const channel = await notificationChannelsAPI.update(id, input);
        revalidateChannels();
        return { success: true, channel };
    } catch (error) {
        return {
            success: false,
            error: apiErrorText(error),
        };
    }
}

/** Pause a channel, or resume it. */
export async function pauseNotificationChannel(
    id: string,
    disabled: boolean,
): Promise<ChannelMutationResult> {
    await ensureAuth();
    try {
        const channel = await notificationChannelsAPI.update(id, { disabled });
        revalidateChannels();
        return { success: true, channel };
    } catch (error) {
        return {
            success: false,
            error: apiErrorText(error),
        };
    }
}

/** The last attempts to deliver through a channel, newest first. */
export async function listNotificationChannelDeliveries(
    id: string,
): Promise<ChannelDeliveriesResult> {
    await ensureAuth();
    try {
        const deliveries = await notificationChannelsAPI.deliveries(id);
        return { success: true, deliveries };
    } catch (error) {
        return {
            success: false,
            error: apiErrorText(error),
        };
    }
}

/** Send a test notification through a channel (Test button). */
export async function sendNotificationChannelTest(id: string): Promise<ChannelTestResult> {
    await ensureAuth();
    try {
        const result = await notificationChannelsAPI.sendTest(id);
        // The answer can set or take away the "Verified" mark of the channel.
        revalidateChannels();
        // The provider plugin returns `{ status, error?, providerMessageId? }`.
        // A delivered/queued status is success; a returned `error` is failure.
        const ok = !result.error && result.status !== 'failed';
        return {
            success: ok,
            status: result.status,
            providerMessageId: result.providerMessageId,
            verified: result.verified,
            error: result.error,
        };
    } catch (error) {
        return {
            success: false,
            error: apiErrorText(error),
        };
    }
}

/** Delete a notification channel. */
export async function deleteNotificationChannel(id: string): Promise<ChannelMutationResult> {
    await ensureAuth();
    try {
        await notificationChannelsAPI.remove(id);
        revalidateChannels();
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: apiErrorText(error),
        };
    }
}
