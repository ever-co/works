'use client';

import { useEffect } from 'react';
import { useRouter } from '@/i18n/navigation';
import {
    BROWSER_TIMEZONE_COOKIE,
    detectBrowserTimezone,
    parseBrowserTimezone,
    readTimezoneCookie,
    timezoneCookie,
} from '@/lib/browser-timezone';
import { detectPageTimeZone } from '@/lib/page-time-zone';
import { SAVED_TIMEZONE_COOKIE } from '@/lib/saved-time-zone-cookie';
import { useServerTimeZone } from './PageTimeZone';

function remember(cookieName: string, timeZone: string | null): void {
    if (readTimezoneCookie(cookieName, document.cookie) === timeZone) return;
    if (timeZone === null) {
        document.cookie = `${cookieName}=; path=/; max-age=0`;
        return;
    }
    const secure = window.location.protocol === 'https:';
    document.cookie = timezoneCookie(cookieName, timeZone, { secure });
}

/**
 * Brings this browser's cookies in line with the account: the zone may have been chosen on another
 * device, or by the person who used this browser before. When the page was rendered in another
 * zone, it is rendered once more. Renders nothing.
 *
 * `timeZone` is `null` when none was chosen, and `undefined` when the account did not answer; the
 * cookie stays as it is then.
 */
export function SavedTimeZone({ timeZone }: { timeZone: string | null | undefined }) {
    const router = useRouter();
    const serverTimeZone = useServerTimeZone();

    useEffect(() => {
        if (timeZone !== undefined) {
            remember(SAVED_TIMEZONE_COOKIE, parseBrowserTimezone(timeZone));
        }
        const browserTimeZone = detectBrowserTimezone();
        if (browserTimeZone) {
            remember(BROWSER_TIMEZONE_COOKIE, browserTimeZone);
        }

        const pageTimeZone = detectPageTimeZone();
        if (!pageTimeZone || !serverTimeZone) return;
        if (pageTimeZone !== serverTimeZone) router.refresh();
    }, [timeZone, serverTimeZone, router]);

    return null;
}
