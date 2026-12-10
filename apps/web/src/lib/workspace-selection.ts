import 'server-only';
import { jwtDecode } from 'jwt-decode';
import type { NextResponse } from 'next/server';
import { hostOnlyCookieName, isPublicUrlHttps } from './auth/cookies';
import {
    API_SCOPE_HEADER,
    PERSONAL_SCOPE_SENTINEL,
    isWorkspaceExitPath,
    parseWorkspacePath,
    parseWorkspaceSelector,
    serializeWorkspaceScope,
    type WorkspaceScope,
} from './workspace-scope';

/**
 * The workspace a person last picked in the switcher, kept in this browser.
 *
 * There is ONE selection: the account's `lastScopeOrganizationId`, which only
 * an explicit switch (`POST /api/users/me/scope`) or the Organization becoming
 * inaccessible changes. This cookie is its per-browser copy, written only from
 * the API's confirmed answer, so the proxy can open a new tab, a bookmark or a
 * reload of an unprefixed address in the selected Organization without asking
 * the API on every page.
 *
 * The value is `<owner>.<selector>` — the selector in the per-tab grammar
 * (`personal` | `org:<slug>`), the owner a digest of the signed-in account, so
 * a second person signing in on the same browser never inherits the first
 * person's selection.
 */
const WORKSPACE_SELECTION_COOKIE = 'everworks_workspace';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function workspaceSelectionCookieName(): string {
    return hostOnlyCookieName(WORKSPACE_SELECTION_COOKIE);
}

/**
 * Who a selection belongs to: a digest of the account id (or, for an opaque
 * session token, of the token), so the cookie names no account.
 */
export async function workspaceSelectionOwner(token: string): Promise<string> {
    let subject = `t:${token}`;
    try {
        const { sub } = jwtDecode<{ sub?: unknown }>(token);
        if (typeof sub === 'string' && sub.length > 0) subject = `u:${sub}`;
    } catch {
        // An opaque token: bind the selection to the session itself.
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(subject));
    return Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
        byte.toString(16).padStart(2, '0'),
    ).join('');
}

export function encodeWorkspaceSelection(owner: string, scope: WorkspaceScope): string {
    return `${owner}.${serializeWorkspaceScope(scope)}`;
}

/** The selection in a cookie value, or `null` when it is absent, malformed or someone else's. */
export function readWorkspaceSelection(
    value: string | undefined,
    owner: string,
): WorkspaceScope | null {
    if (!value) return null;
    const separator = value.indexOf('.');
    if (separator <= 0 || value.slice(0, separator) !== owner) return null;
    try {
        return parseWorkspaceSelector(value.slice(separator + 1));
    } catch {
        return null;
    }
}

/** The account's answer (`organizationSlug`) as a workspace, or `null` when it is not one. */
export function selectionFromActiveScope(body: unknown): WorkspaceScope | null {
    if (typeof body !== 'object' || body === null || !('organizationSlug' in body)) return null;
    const slug = (body as { organizationSlug: unknown }).organizationSlug;
    if (slug === null) return { kind: 'personal' };
    if (typeof slug !== 'string') return null;
    try {
        return parseWorkspaceSelector(`org:${slug}`);
    } catch {
        return null;
    }
}

/** A slow API must not hold a page: past this the page opens unredirected. */
const ACCOUNT_SELECTION_TIMEOUT_MS = 2_000;

/**
 * Read the account's selection once, for a browser that has no copy of it yet.
 * Asked in the personal scope: the selection belongs to the account, and an
 * Organization header would make the API resolve (and could 404 on) a slug
 * unrelated to the question. `null` on any failure — the page then opens where
 * its address says, and the next entry asks again.
 */
export async function fetchAccountSelection(
    apiUrl: string,
    token: string,
): Promise<WorkspaceScope | null> {
    try {
        const response = await fetch(`${apiUrl}/users/me/scope`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                [API_SCOPE_HEADER]: PERSONAL_SCOPE_SENTINEL,
            },
            cache: 'no-store',
            signal: AbortSignal.timeout(ACCOUNT_SELECTION_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        return selectionFromActiveScope(await response.json());
    } catch {
        return null;
    }
}

export function setWorkspaceSelectionCookie(
    response: NextResponse,
    owner: string,
    scope: WorkspaceScope,
): void {
    response.cookies.set(workspaceSelectionCookieName(), encodeWorkspaceSelection(owner, scope), {
        httpOnly: true,
        secure: isPublicUrlHttps(),
        sameSite: 'lax',
        path: '/',
        maxAge: ONE_YEAR_SECONDS,
    });
}

/**
 * The app's front door: the addresses that open "the app" rather than a page
 * in it (a new tab, a typed or bookmarked home address, the landing after any
 * sign-in, the invitation page's dashboard button). Only these open the saved
 * selection. Any other unprefixed address names a page of the personal
 * workspace and keeps that meaning, so a shared or bookmarked link to a
 * personal Work, Agent or Task never lands in an Organization where it does
 * not exist.
 */
const FRONT_DOORS: ReadonlySet<string> = new Set(['/', '/dashboard', '/dashboard/']);

type WorkspaceRestore =
    | { readonly action: 'stay' }
    | { readonly action: 'enter'; readonly slug: string }
    | { readonly action: 'seed' };

export interface WorkspaceRestoreInput {
    /** The visible path of a signed-in page request with no `/org/<slug>` prefix. */
    readonly pathname: string;
    readonly referer: string | null;
    /** Origins this app is served from (the configured public one, the request's own). */
    readonly origins: readonly string[];
    /** The selection from this browser's cookie, already checked against the account. */
    readonly selection: WorkspaceScope | null;
    /** Whether a same-origin path is a signed-in app page (not public, not an exit, not an asset). */
    readonly isAppPage: (pathname: string) => boolean;
}

/**
 * Which workspace an unprefixed page belongs in. An unprefixed path is both
 * the personal workspace and the shape most in-app links are written in, so:
 *
 *  1. Navigation from a page of this app keeps that tab where it is. An
 *     Organization tab stays in its Organization even when a link, a server
 *     redirect or an API-supplied URL forgot the prefix — clicking around can
 *     never move the tab (nor can another tab's switch). A personal tab stays
 *     personal.
 *  2. Entering the app through its front door (`/`, `/dashboard`) — a new
 *     tab, a typed or bookmarked home address, the landing after any sign-in —
 *     opens the selection. Any other entry names a page and keeps it.
 *  3. With no usable selection in this browser yet, the caller asks the
 *     account (`seed`).
 */
export function decideWorkspaceRestore(input: WorkspaceRestoreInput): WorkspaceRestore {
    if (isWorkspaceExitPath(input.pathname)) return { action: 'stay' };

    const tab = tabWorkspace(input);
    if (tab !== null) {
        return tab.kind === 'organization'
            ? { action: 'enter', slug: tab.slug }
            : { action: 'stay' };
    }
    if (!FRONT_DOORS.has(input.pathname)) return { action: 'stay' };
    if (input.selection === null) return { action: 'seed' };
    return input.selection.kind === 'organization'
        ? { action: 'enter', slug: input.selection.slug }
        : { action: 'stay' };
}

/** The workspace of the page this request was made from, when that page is one of ours. */
function tabWorkspace(input: WorkspaceRestoreInput): WorkspaceScope | null {
    if (!input.referer) return null;
    let url: URL;
    try {
        url = new URL(input.referer);
    } catch {
        return null;
    }
    if (!input.origins.includes(url.origin)) return null;

    let scope: WorkspaceScope;
    try {
        scope = parseWorkspacePath(url.pathname);
    } catch {
        return null;
    }
    if (scope.kind === 'organization') return scope;
    return input.isAppPage(url.pathname) ? scope : null;
}
