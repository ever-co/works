import { LOCALES } from '../constants';

/** The header the API reads to write a person's e-mails in the language of their page. */
export const PAGE_LOCALE_HEADER = 'x-ever-locale';

/** next-intl's middleware sets it on every page and server action request. */
const NEXT_INTL_LOCALE_HEADER = 'x-next-intl-locale';

/** next-intl keeps the chosen language in this cookie (`localePrefix: 'never'`). */
const LOCALE_COOKIE = 'NEXT_LOCALE';

function knownLocale(value: string | null | undefined): string | null {
    if (!value) {
        return null;
    }
    const known: readonly string[] = LOCALES;
    if (!known.includes(value)) {
        return null;
    }
    return value;
}

function decoded(value: string): string | null {
    try {
        return decodeURIComponent(value);
    } catch {
        // A cookie that is not valid percent-encoding names no language.
        return null;
    }
}

function cookieValue(cookieHeader: string | null, name: string): string | null {
    if (!cookieHeader) {
        return null;
    }
    for (const pair of cookieHeader.split(';')) {
        const [key, ...rest] = pair.trim().split('=');
        if (key === name) {
            return decoded(rest.join('='));
        }
    }
    return null;
}

/**
 * The language of the page a request to the API comes from. Route handlers under
 * `/api` (the sign-in callbacks) are not seen by the middleware, so the cookie
 * answers for them. Null when neither names one of our languages.
 */
export function pageLocaleOf(requestHeaders: Headers): string | null {
    const fromMiddleware = knownLocale(requestHeaders.get(NEXT_INTL_LOCALE_HEADER));
    if (fromMiddleware) {
        return fromMiddleware;
    }
    return knownLocale(cookieValue(requestHeaders.get('cookie'), LOCALE_COOKIE));
}
