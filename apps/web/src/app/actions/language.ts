'use server';

import { authAPI } from '@/lib/api/auth';
import { getAuthFromRequest } from '@/lib/auth';
import { LOCALES } from '@/lib/constants';

function isWebLocale(value: string): boolean {
    const locales: readonly string[] = LOCALES;
    return locales.includes(value);
}

/**
 * Keeps the language a signed-in person switched to on their own account, so the
 * e-mails sent to them follow it. Without a session nothing is stored. A failure is
 * swallowed: the page has switched already and stays switched.
 */
export async function rememberLanguage(locale: string): Promise<void> {
    if (!isWebLocale(locale)) {
        return;
    }
    try {
        const auth = await getAuthFromRequest();
        const signedIn = auth.isAuthenticated && !auth.isExpired;
        if (!signedIn) {
            return;
        }
        await authAPI.updateProfile({ locale });
    } catch {
        // Nothing to tell the person: the language they picked is already on screen.
    }
}
