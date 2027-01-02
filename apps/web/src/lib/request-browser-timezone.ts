import { cookies } from 'next/headers';
import { BROWSER_TIMEZONE_COOKIE, parseBrowserTimezone } from './browser-timezone';

/** The zone of the browser that made this request, or null when it is not known yet. */
export async function requestBrowserTimezone(): Promise<string | null> {
    const cookie = (await cookies()).get(BROWSER_TIMEZONE_COOKIE);
    return parseBrowserTimezone(cookie?.value);
}
