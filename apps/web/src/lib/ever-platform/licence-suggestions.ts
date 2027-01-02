import { EVER_PLATFORM_SETTINGS_PATH, type EverLicenceSummaryView } from '@ever-works/contracts';

/**
 * What the browser keeps for the suggestion a self-hosted installation shows
 * its owners and administrators: the "Connect to Ever Platform" card of the
 * setup wizard a person answered "Not now" to.
 *
 * It is kept in `localStorage`, per person (the app has no store of a person's
 * preferences on the server), under a versioned key. Nothing here is sent
 * anywhere, and nothing here ever holds an action back: it only decides whether
 * the suggestion is shown again.
 */
const CONNECT_CARD_KEY = 'ew-connect-card-dismissed:v1';

export const connectCardStorageKey = (userId: string): string => `${CONNECT_CARD_KEY}:${userId}`;

/** `null` when there is nothing stored or the storage cannot be read (private mode, a quota). */
export function readStored(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

/** Best effort: the component's own state already hides what was dismissed. */
export function writeStored(key: string, value: string): void {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // Storage unavailable: the suggestion comes back on the next load.
    }
}

/**
 * A path inside this installation's web app, whatever the summary carried: a
 * suggestion never sends a person to another site.
 */
function inAppPath(path: unknown): string {
    // One leading slash, then no second slash and no backslash anywhere:
    // `//host` and `/\host` are other sites to a browser.
    const inApp =
        typeof path === 'string' &&
        path.startsWith('/') &&
        !path.startsWith('//') &&
        !path.includes('\\');
    return inApp ? (path as string) : EVER_PLATFORM_SETTINGS_PATH;
}

/** The connection section of Settings → Ever Platform, where the form for a connect code is. */
export function connectionSectionHref(
    summary: Pick<EverLicenceSummaryView, 'links'> | null | undefined,
): string {
    return `${inAppPath(summary?.links?.connect)}#connection`;
}

/** The "Connect to Ever Platform" card of the setup wizard, for a person who can act on it. */
export interface ConnectSuggestion {
    /** Whose "Not now" is remembered. */
    readonly userId: string;
    /** Settings → Ever Platform, a path inside this installation's web app. */
    readonly href: string;
    /**
     * The Ever Connect module is not loaded: the page behind `href` says how
     * the operator switches it on, instead of showing the form for a code.
     */
    readonly needsOperator: boolean;
}

/**
 * The card for this person, or `null`: no summary (a regular member, an
 * installation operated by Ever), already connected, or connecting is someone
 * else's (the platform administrator's).
 */
export function connectSuggestionOf(
    summary: Pick<EverLicenceSummaryView, 'connectAction' | 'links'> | null | undefined,
    userId: string | null | undefined,
): ConnectSuggestion | null {
    if (!summary || !userId) return null;
    if (summary.connectAction !== 'connect' && summary.connectAction !== 'enable_module') {
        return null;
    }
    return {
        userId,
        href: inAppPath(summary.links?.connect),
        needsOperator: summary.connectAction === 'enable_module',
    };
}
