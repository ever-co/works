const SIGN_IN_PATH = /^\/(auth|oauth)\//;

/** MySQL stores at most this many characters of it. */
const LONGEST_USER_AGENT = 255;

/** The browser of the visitor behind this request, or null when it names none. */
export function visitorBrowser(requestHeaders: Headers): string | null {
    const userAgent = requestHeaders.get('user-agent')?.trim();
    if (!userAgent) return null;
    return userAgent.slice(0, LONGEST_USER_AGENT);
}

/**
 * The same, for a call that can sign somebody in: the API keeps it with the session, and
 * Settings, Security shows it. All other calls go out as the web server's own, because a crawler
 * that opens a public page must not reach the API under the crawler's name.
 */
export function signInBrowser(endpoint: string, requestHeaders: Headers): string | null {
    if (!SIGN_IN_PATH.test(endpoint)) return null;
    return visitorBrowser(requestHeaders);
}
