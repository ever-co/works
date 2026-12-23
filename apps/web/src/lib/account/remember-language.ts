import 'server-only';
import { authAPI } from '@/lib/api/auth';
import { getAuthFromRequest } from '@/lib/auth';
import { LOCALES } from '@/lib/constants';

/** How long the web waits for the API to store the language before it gives up the request. */
export const SAVE_TIME_LIMIT_MS = 5000;

function isWebLocale(value: unknown): value is string {
    const locales: readonly unknown[] = LOCALES;
    return locales.includes(value);
}

/**
 * Keeps the language a signed-in person switched to on their own account, so the
 * e-mails sent to them follow it. Without a session nothing is stored. A failure or
 * a slow API is swallowed: the page has switched already and stays switched.
 */
export async function rememberLanguage(locale: unknown): Promise<void> {
    if (!isWebLocale(locale)) {
        return;
    }
    try {
        const auth = await getAuthFromRequest();
        const signedIn = auth.isAuthenticated && !auth.isExpired;
        if (!signedIn) {
            return;
        }
        await authAPI.updateLanguage(locale, AbortSignal.timeout(SAVE_TIME_LIMIT_MS));
    } catch {
        // Nothing to tell the person: the language they picked is already on screen.
    }
}
