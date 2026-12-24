import 'server-only';
import { authAPI } from '@/lib/api/auth';
import { getAuthFromRequest } from '@/lib/auth';
import { LOCALES } from '@/lib/constants';

/** How long the web waits for the API to store the language before it gives up the request. */
export const SAVE_TIME_LIMIT_MS = 5000;

/** The limit for a save that is tried again: an API that was too slow once often still is. */
export const PATIENT_SAVE_TIME_LIMIT_MS = 30_000;

function isWebLocale(value: unknown): value is string {
    const locales: readonly unknown[] = LOCALES;
    return locales.includes(value);
}

async function save(locale: unknown, givesUp: () => AbortSignal): Promise<boolean> {
    if (!isWebLocale(locale)) {
        return false;
    }
    let signal: AbortSignal | null = null;
    try {
        const auth = await getAuthFromRequest();
        const signedIn = auth.isAuthenticated && !auth.isExpired;
        if (!signedIn) {
            return false;
        }
        signal = givesUp();
        await authAPI.updateLanguage(locale, signal);
        return false;
    } catch {
        // Nothing to tell the person: the language they picked is already on screen.
        return signal?.aborted === true;
    }
}

/**
 * Keeps the language a signed-in person switched to on their own account, so the
 * e-mails sent to them follow it. Without a session nothing is stored. A failure or
 * a slow API is swallowed: the page has switched already and stays switched.
 *
 * Answers whether the request was given up because the API took too long. The API drops
 * such a save, so that it cannot replace a newer choice, and it has to be tried again.
 */
export async function rememberLanguage(locale: unknown): Promise<boolean> {
    return save(locale, () => AbortSignal.timeout(SAVE_TIME_LIMIT_MS));
}

/** The same with more time. `superseded` ends it as soon as the person has made a newer choice. */
export async function rememberLanguagePatiently(
    locale: unknown,
    superseded: AbortSignal,
): Promise<boolean> {
    return save(locale, () =>
        AbortSignal.any([superseded, AbortSignal.timeout(PATIENT_SAVE_TIME_LIMIT_MS)]),
    );
}
