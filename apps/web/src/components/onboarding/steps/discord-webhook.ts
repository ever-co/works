/** The notification channel plugin behind the Discord card of the Communication step. */
export const DISCORD_CHANNEL_PLUGIN_ID = 'discord-channel';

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
