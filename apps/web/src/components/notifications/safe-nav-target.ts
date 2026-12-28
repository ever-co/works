// Security: notification.actionUrl is server-sourced and only ever meant to be a
// relative in-app path (e.g. "/works/123", "/settings"). Guard router.push against
// open redirect: accept only same-origin absolute URLs or single-leading-slash
// relative paths, rejecting protocol-relative ("//evil.com"), backslash-obfuscated
// ("/\evil.com") and any other-origin/scheme target a compromised writer could inject.
export function isSafeNavTarget(raw: string): boolean {
    const url = raw.trim();
    if (!url) return false;
    if (url.startsWith('/')) {
        return !url.startsWith('//') && !url.startsWith('/\\');
    }
    try {
        return new URL(url).origin === window.location.origin;
    } catch {
        return false;
    }
}
