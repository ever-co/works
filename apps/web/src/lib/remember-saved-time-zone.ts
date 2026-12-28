import 'server-only';
import { cookies } from 'next/headers';
import { isPublicUrlHttps } from './auth/cookie-policy';
import { ONE_YEAR_SECONDS } from './browser-timezone';
import { SAVED_TIMEZONE_COOKIE } from './saved-time-zone-cookie';

/**
 * Lets the pages know the zone that was just saved, `null` for none. Only in a Server Action or a
 * route handler. Scripts may read it: the browser formats most of the times itself.
 */
export async function rememberSavedTimeZone(timeZone: string | null): Promise<void> {
    const cookieStore = await cookies();
    const maxAge = timeZone === null ? 0 : ONE_YEAR_SECONDS;
    cookieStore.set(SAVED_TIMEZONE_COOKIE, timeZone ?? '', {
        path: '/',
        sameSite: 'lax',
        secure: isPublicUrlHttps(),
        maxAge,
    });
}
