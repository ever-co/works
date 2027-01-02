import { toEmailLocale, type EmailLocale } from '../../mail/email-locale';

/**
 * Sent by the web app on every call it makes for a person: the language of the page
 * they are on. Other clients (CLI, node client) send nothing.
 */
export const REQUEST_LOCALE_HEADER = 'x-ever-locale';

/** The language of the page the request came from, or null when it is absent or not one of ours. */
export function readRequestLocale(
    headers: Record<string, unknown> | undefined | null,
): EmailLocale | null {
    const value = headers?.[REQUEST_LOCALE_HEADER];
    if (Array.isArray(value)) {
        return toEmailLocale(value[0]);
    }
    return toEmailLocale(value);
}
