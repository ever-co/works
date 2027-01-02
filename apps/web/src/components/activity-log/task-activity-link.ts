import { ROUTES } from '@/lib/constants';
import { buildWorkspaceHref, type WorkspaceScope } from '@/lib/workspace-scope';

/** An Organization the reader belongs to, as the workspace switcher lists it. */
export interface ReaderOrganization {
    id: string;
    slug: string;
}

export interface TaskActivityLinkInput {
    taskId: string;
    /** The row's Organization: `null` for a personal Task, absent when the row does not say. */
    organizationId?: string | null;
    organizations: readonly ReaderOrganization[];
    /** The workspace of the page showing the row, `null` on a malformed Organization address. */
    pageScope: WorkspaceScope | null;
}

/**
 * Where the name of a Task in an Activity row leads, or `null` when no Task page would open.
 *
 * The Activity page lists the reader's rows of every workspace, while a Task page opens only
 * inside the workspace its Task belongs to. A Task of an Organization opens at that
 * Organization's address from any page. A personal Task opens from a personal page only: on an
 * Organization's page its address would be moved into that Organization. A row that does not
 * say its Organization, or names one the reader is not in, links nowhere.
 */
export function taskActivityHref({
    taskId,
    organizationId,
    organizations,
    pageScope,
}: TaskActivityLinkInput): string | null {
    if (organizationId === undefined) {
        return null;
    }
    if (organizationId === null) {
        return personalTaskHref(taskId, pageScope);
    }
    const organization = organizations.find((candidate) => candidate.id === organizationId);
    if (!organization) {
        return null;
    }
    const scope: WorkspaceScope = { kind: 'organization', slug: organization.slug };
    return buildWorkspaceHref(scope, ROUTES.DASHBOARD_TASK(taskId));
}

function personalTaskHref(taskId: string, pageScope: WorkspaceScope | null): string | null {
    const onPersonalPage = pageScope?.kind === 'personal';
    if (!onPersonalPage) {
        return null;
    }
    return ROUTES.DASHBOARD_TASK(taskId);
}
