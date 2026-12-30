import { buildWorkspaceHref, isOrganizationSlug, type WorkspaceScope } from './workspace-scope';
import { browserApiFetch } from './api/browser-api';
import { waitForEarlierActions } from './leave-page';

type WorkspaceLocation = Pick<Location, 'origin' | 'assign'>;

interface ActiveScopeAnswer {
    organizationSlug?: string | null;
}

function selectionOf(answer: ActiveScopeAnswer): WorkspaceScope | null {
    if (answer.organizationSlug === null) return { kind: 'personal' };
    if (
        typeof answer.organizationSlug === 'string' &&
        isOrganizationSlug(answer.organizationSlug)
    ) {
        return { kind: 'organization', slug: answer.organizationSlug };
    }
    return null;
}

/**
 * Save the person's workspace selection — the one source of truth for where
 * new tabs, bookmarks, reloads of unprefixed pages and the next sign-in open.
 * Resolves only after the membership-validated endpoint confirms the exact
 * workspace (and the BFF has copied it into this browser's selection cookie).
 */
export async function persistWorkspaceSelection(scope: WorkspaceScope): Promise<void> {
    if (scope.kind === 'organization' && !isOrganizationSlug(scope.slug)) {
        throw new Error('Invalid Organization workspace');
    }
    const organizationSlug = scope.kind === 'organization' ? scope.slug : null;

    const response = await browserApiFetch('/api/users/me/scope', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationSlug }),
    });
    if (!response.ok) {
        throw new Error(`Failed to persist active Organization (${response.status})`);
    }

    const persisted = (await response.json()) as ActiveScopeAnswer;
    if (persisted.organizationSlug !== organizationSlug) {
        throw new Error('The persisted active Organization did not match the selection');
    }
}

/** {@link persistWorkspaceSelection} for an Organization. */
export async function persistActiveOrganization(organizationSlug: string): Promise<void> {
    if (!isOrganizationSlug(organizationSlug)) {
        throw new Error('Invalid Organization workspace');
    }
    await persistWorkspaceSelection({ kind: 'organization', slug: organizationSlug });
}

/**
 * The account's current selection. The API answers the bare Tenant (personal)
 * when the selected Organization is no longer accessible, so this is where a
 * tab standing in such an Organization should go.
 */
export async function readWorkspaceSelection(): Promise<WorkspaceScope> {
    const response = await browserApiFetch('/api/users/me/scope', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
    });
    if (!response.ok) {
        throw new Error(`Failed to read the active Organization (${response.status})`);
    }
    const selection = selectionOf((await response.json()) as ActiveScopeAnswer);
    if (selection === null) {
        throw new Error('Invalid workspace scope');
    }
    return selection;
}

/**
 * Leave without a Referer. A workspace switch is an entry into the selected
 * workspace: the proxy keeps an unprefixed request from a page of this app in
 * that page's workspace, so a switch to the personal workspace that named the
 * Organization tab it came from would be sent straight back into it.
 */
function assignWithoutReferrer(href: string): void {
    const link = document.createElement('a');
    link.href = href;
    link.rel = 'noreferrer';
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
}

function currentLocation(): WorkspaceLocation {
    return { origin: window.location.origin, assign: assignWithoutReferrer };
}

/**
 * Cross a workspace boundary with a fresh document. This deliberately avoids
 * the client router so scope-sensitive caches and BFF requests are recreated
 * from the canonical visible pathname. A new document drops the saves still waiting on this page,
 * so they finish first.
 */
export function navigateToWorkspaceDashboard(
    scope: WorkspaceScope,
    location: WorkspaceLocation = currentLocation(),
): void {
    navigateToWorkspacePage(scope, '/dashboard', location);
}

/**
 * {@link navigateToWorkspaceDashboard} for any page of a workspace, given as
 * its unprefixed path (`/agents/<id>`).
 */
export function navigateToWorkspacePage(
    scope: WorkspaceScope,
    page: string,
    location: WorkspaceLocation = currentLocation(),
): void {
    if (scope.kind === 'organization' && !isOrganizationSlug(scope.slug)) {
        throw new Error('Invalid Organization workspace');
    }

    const pathname = buildWorkspaceHref(scope, page);
    const target = new URL(pathname, location.origin);
    if (target.origin !== location.origin) {
        throw new Error('Workspace navigation must remain same-origin');
    }

    void waitForEarlierActions().then(() => location.assign(target.href));
}
