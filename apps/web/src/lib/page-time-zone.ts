/**
 * The time zone the pages show their times in.
 *
 * The order is the one the API uses for Home's day (`packages/agent/src/home/home-window.ts`):
 * the zone the person chose in Settings, then the zone of the browser, then UTC. The server reads
 * both zones from cookies, so a page never waits for the API to know them. The account stays the
 * source: `SavedTimeZone` brings the cookie in line with it whenever the dashboard is opened.
 *
 * Client-safe: no server imports.
 */

import {
    BROWSER_TIMEZONE_COOKIE,
    detectBrowserTimezone,
    parseBrowserTimezone,
    readTimezoneCookie,
} from './browser-timezone';
import { SAVED_TIMEZONE_COOKIE } from './saved-time-zone-cookie';

export const FALLBACK_TIME_ZONE = 'UTC';

/** The zone for a server render. A missing or damaged value falls through to the next one. */
export function resolvePageTimeZone(readCookie: (name: string) => string | undefined): string {
    const saved = parseBrowserTimezone(readCookie(SAVED_TIMEZONE_COOKIE));
    if (saved) return saved;
    const browser = parseBrowserTimezone(readCookie(BROWSER_TIMEZONE_COOKIE));
    return browser ?? FALLBACK_TIME_ZONE;
}

/**
 * The same choice in the browser, where the device's own zone is known without its cookie. `null`
 * when neither is usable; the zone of the server render holds then.
 */
export function detectPageTimeZone(): string | null {
    const saved = readTimezoneCookie(SAVED_TIMEZONE_COOKIE, document.cookie);
    return saved ?? detectBrowserTimezone();
}
