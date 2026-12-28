import type { NotificationChannel } from '@/lib/api/notification-channels';

/**
 * The API refuses a second channel with the same name at the same provider, a paused one counts too.
 * `ownId` is the channel that is being renamed.
 */
export function isNameTaken(
    channels: readonly NotificationChannel[],
    pluginId: string,
    name: string,
    ownId?: string,
): boolean {
    return channels.some((other) => {
        const isAnotherChannel = other.id !== ownId;
        const isSameProvider = other.pluginId === pluginId;
        return isAnotherChannel && isSameProvider && other.name === name;
    });
}
