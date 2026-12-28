import type {
    NotificationChannel,
    NotificationChannelDeliveryLog,
    NotificationChannelDeliveryStatus,
} from '@ever-works/agent/entities';

/** One attempt to deliver a message, as the owner of the channel sees it. */
export interface ChannelDeliveryView {
    readonly id: string;
    readonly status: NotificationChannelDeliveryStatus;
    readonly error: string | null;
    readonly createdAt: Date;
}

export type ChannelWithLastDelivery = NotificationChannel & {
    readonly lastDelivery: ChannelDeliveryView | null;
};

const MAX_ERROR_TEXT_LENGTH = 240;

/** Shorter values, like `on` or `us-1`, are ordinary words of an error text. */
const SHORTEST_MASKED_VALUE = 6;

const MASK = '•••';

/** Scheme, sign-in part, host, and what follows the host. */
const WEB_ADDRESS = /(https?:\/\/)([^\s/?#@"'<>]*@)?([^\s/?#@"'<>]+)([/?#][^\s"'<>]*)?/gi;

const BOT_TOKEN = /\d{6,}:[A-Za-z0-9_-]{20,}/g;

/** The path and the query of a webhook address are its password, the host is not. */
function maskedAddress(
    _address: string,
    scheme: string,
    _signIn: string | undefined,
    host: string,
    rest = '',
): string {
    const separator = rest.slice(0, 1);
    const namesOnlyTheHost = rest === separator;
    if (namesOnlyTheHost) return `${scheme}${host}${separator}`;
    return `${scheme}${host}${separator}${MASK}`;
}

function pathOf(address: string): string {
    if (!URL.canParse(address)) return '';
    const url = new URL(address);
    return `${url.pathname}${url.search}`;
}

/** Longest first, so that a value inside a longer one leaves no rest behind. */
function valuesToMask(targetConfig: Record<string, unknown> | null | undefined): string[] {
    const saved = Object.values(targetConfig ?? {}).filter((value) => typeof value === 'string');
    const paths = saved.map(pathOf);
    return [...saved, ...paths]
        .filter((value) => value.length >= SHORTEST_MASKED_VALUE)
        .sort((a, b) => b.length - a.length);
}

/**
 * Security: a provider can repeat the address or the token it was called with in its answer, and
 * the log keeps that text. What leaves the API names the host and the reason, never the secret.
 */
export function deliveryErrorText(
    message: string | null | undefined,
    targetConfig: Record<string, unknown> | null | undefined,
): string | null {
    if (!message) return null;
    const withoutAddresses = message.replace(WEB_ADDRESS, maskedAddress);
    const withoutTokens = withoutAddresses.replace(BOT_TOKEN, MASK);
    const masked = valuesToMask(targetConfig).reduce(
        (text, value) => text.replaceAll(value, MASK),
        withoutTokens,
    );
    if (masked.length <= MAX_ERROR_TEXT_LENGTH) return masked;
    return `${masked.slice(0, MAX_ERROR_TEXT_LENGTH)}…`;
}

export function toDeliveryView(
    row: NotificationChannelDeliveryLog,
    channel: NotificationChannel,
): ChannelDeliveryView {
    return {
        id: row.id,
        status: row.status,
        error: deliveryErrorText(row.errorMessage, channel.targetConfig),
        createdAt: row.createdAt,
    };
}
