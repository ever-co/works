/**
 * The page is rendered on the server, which cannot know the visitor's time zone, so the expiry
 * is written in UTC and names it. Without the zone, 23:30 UTC on 31 December reads as a different
 * day for half of the visitors, with nothing to tell them.
 */
const EXPIRY_FORMAT: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
};

/** The invitation's expiry in the page's language, or the raw value when it is not a date. */
export function formatClaimExpiry(expiresAt: string, locale: string): string {
    const date = new Date(expiresAt);
    if (Number.isNaN(date.getTime())) {
        return expiresAt;
    }
    return new Intl.DateTimeFormat(locale, EXPIRY_FORMAT).format(date);
}
