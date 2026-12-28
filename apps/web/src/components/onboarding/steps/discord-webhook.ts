import type { UserPlugin } from '@/lib/api/plugins';

/** The notification channel plugin behind the Discord card of the Communication step. */
export const DISCORD_CHANNEL_PLUGIN_ID = 'discord-channel';

/**
 * The Discord plugin among the plugins of the setup: `null` when this installation ships
 * without it, `undefined` when the list could not be read. Every installation has plugins
 * for the setup, so an empty list is a failed read.
 */
export function discordPluginOf(
    pluginsById: Readonly<Record<string, UserPlugin | undefined>>,
): UserPlugin | null | undefined {
    const isListRead = Object.keys(pluginsById).length > 0;
    if (!isListRead) {
        return undefined;
    }
    return pluginsById[DISCORD_CHANNEL_PLUGIN_ID] ?? null;
}

const DISCORD_HOSTS: readonly string[] = ['discord.com', 'discordapp.com'];

function isDiscordHost(hostname: string): boolean {
    return DISCORD_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export function isDiscordWebhookUrl(value: string): boolean {
    if (!URL.canParse(value)) {
        return false;
    }
    const url = new URL(value);
    const isSecure = url.protocol === 'https:';
    const isWebhookPath = url.pathname.includes('/webhooks/');
    return isSecure && isWebhookPath && isDiscordHost(url.hostname);
}
