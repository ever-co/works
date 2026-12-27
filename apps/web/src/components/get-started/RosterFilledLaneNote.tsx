'use client';

import type { MouseEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { OrganizationResponse, RosterLaneHolder } from '@ever-works/contracts/api';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { useOrganizations } from '@/lib/hooks/use-organizations';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { opensInThisTab } from '@/lib/opens-in-this-tab';
import { navigateToWorkspacePage } from '@/lib/workspace-navigation';
import { buildWorkspaceHref, type WorkspaceScope } from '@/lib/workspace-scope';

const PERSONAL: WorkspaceScope = { kind: 'personal' };
const LINK_CLASS = 'underline hover:text-primary';

export interface RosterFilledLaneNoteProps {
    readonly filledBy: RosterLaneHolder;
    readonly isArchived: boolean;
    /** Fires when the link takes the person to another page, as the panel's other links do. */
    readonly onLeave?: () => void;
}

/**
 * Why a roster lane was not set up when another Agent of the person already
 * fills it: which Agent, and in which workspace, with a way to it. A person
 * has one Agent per lane in all their workspaces, so the lane stays theirs
 * until that Agent is deleted, and an archived one comes back from the
 * archived list.
 */
export function RosterFilledLaneNote({ filledBy, isArchived, onLeave }: RosterFilledLaneNoteProps) {
    const t = useTranslations('onboarding.provisioning.failures');
    const { organizations, isLoading } = useOrganizations();
    const here = useWorkspaceScope() ?? PERSONAL;
    const organization = holderOrganization(filledBy, organizations);
    const holderWorkspace = workspaceOf(filledBy, organization);
    const page = holderPage(filledBy, isArchived);
    const agent = (chunks: ReactNode) => (
        <HolderLink workspace={holderWorkspace} here={here} page={page} onLeave={onLeave}>
            {chunks}
        </HolderLink>
    );

    if (isArchived) return <>{t.rich('filledByArchivedAgent', { name: filledBy.name, agent })}</>;
    if (filledBy.organizationId === null) {
        return <>{t.rich('filledInPersonal', { name: filledBy.name, agent })}</>;
    }
    if (organization === null) {
        // Until the person's Organizations have loaded, which one holds the Agent is not known.
        if (isLoading) return null;
        return <>{t('filledInOtherOrganization', { name: filledBy.name })}</>;
    }
    const organizationName = organization.displayName ?? organization.slug;
    return (
        <>
            {t.rich('filledInOrganization', {
                name: filledBy.name,
                organization: organizationName,
                agent,
            })}
        </>
    );
}

function holderOrganization(
    filledBy: RosterLaneHolder,
    organizations: readonly OrganizationResponse[],
): OrganizationResponse | null {
    if (filledBy.organizationId === null) return null;
    return organizations.find((candidate) => candidate.id === filledBy.organizationId) ?? null;
}

/** The holder's workspace, or `null` for an Organization the person cannot open. */
function workspaceOf(
    filledBy: RosterLaneHolder,
    organization: OrganizationResponse | null,
): WorkspaceScope | null {
    if (filledBy.organizationId === null) return PERSONAL;
    if (organization === null) return null;
    return { kind: 'organization', slug: organization.slug };
}

/** An archived Agent is brought back from the archived list; a working one has its own page. */
function holderPage(filledBy: RosterLaneHolder, isArchived: boolean): string {
    if (isArchived) return ROUTES.DASHBOARD_AGENTS_ARCHIVED;
    return ROUTES.DASHBOARD_AGENT(filledBy.agentId);
}

function isSameWorkspace(left: WorkspaceScope, right: WorkspaceScope): boolean {
    if (left.kind === 'personal') return right.kind === 'personal';
    return right.kind === 'organization' && left.slug === right.slug;
}

/**
 * The way to the holder. In this workspace an ordinary link; in an
 * Organization, its prefixed address, which the workspace-aware link opens
 * as a new document. The personal workspace has no prefix to name, so the
 * page opens without a Referer, as the workspace switch does: from an
 * Organization tab, the proxy would otherwise keep it in that Organization.
 */
function HolderLink({
    workspace,
    here,
    page,
    onLeave,
    children,
}: {
    readonly workspace: WorkspaceScope | null;
    readonly here: WorkspaceScope;
    readonly page: string;
    readonly onLeave?: () => void;
    readonly children: ReactNode;
}) {
    if (workspace === null) return <>{children}</>;
    if (isSameWorkspace(workspace, here)) {
        return (
            <Link href={page} onClick={onLeave} className={LINK_CLASS}>
                {children}
            </Link>
        );
    }
    if (workspace.kind === 'organization') {
        return (
            <Link
                href={buildWorkspaceHref(workspace, page)}
                onClick={onLeave}
                className={LINK_CLASS}
            >
                {children}
            </Link>
        );
    }

    const openInPersonalWorkspace = (event: MouseEvent<HTMLAnchorElement>) => {
        onLeave?.();
        if (!opensInThisTab(event, event.currentTarget)) return;
        event.preventDefault();
        navigateToWorkspacePage(PERSONAL, page);
    };
    return (
        <a href={page} rel="noreferrer" onClick={openInPersonalWorkspace} className={LINK_CLASS}>
            {children}
        </a>
    );
}
