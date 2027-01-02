import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderInEnglish as render } from '@/lib/__tests__/english-texts';
import type { WorkspaceScope } from '@/lib/workspace-scope';

const { navigateToWorkspacePage, currentWorkspace, organizationsLoad } = vi.hoisted(() => ({
    navigateToWorkspacePage: vi.fn(),
    currentWorkspace: { scope: { kind: 'personal' } as WorkspaceScope },
    organizationsLoad: { isLoading: false },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({
        href,
        onClick,
        children,
    }: {
        href: string;
        onClick?: () => void;
        children: React.ReactNode;
    }) => (
        <a href={href} onClick={onClick} data-workspace-link="">
            {children}
        </a>
    ),
}));
vi.mock('@/lib/workspace-navigation', () => ({ navigateToWorkspacePage }));
vi.mock('@/lib/hooks/use-workspace-scope', () => ({
    useWorkspaceScope: () => currentWorkspace.scope,
}));
vi.mock('@/lib/hooks/use-organizations', () => ({
    useOrganizations: () => ({
        organizations: [{ id: 'org-garden', slug: 'garden-club', displayName: 'Garden Club' }],
        isLoading: organizationsLoad.isLoading,
        error: null,
        mutate: vi.fn(),
    }),
}));

import { RosterFilledLaneNote } from './RosterFilledLaneNote';

/**
 * A lane the person's other Agent already fills says which Agent, where it
 * is, and leads to it, in whichever workspace it lives.
 */
describe('RosterFilledLaneNote', () => {
    beforeEach(() => {
        navigateToWorkspacePage.mockReset();
        currentWorkspace.scope = { kind: 'personal' };
        organizationsLoad.isLoading = false;
    });

    it('from an Organization, leads to the Agent of the personal workspace without naming the tab', () => {
        currentWorkspace.scope = { kind: 'organization', slug: 'garden-club' };
        const onLeave = vi.fn();
        render(
            <RosterFilledLaneNote
                filledBy={{ agentId: 'agent-1', name: 'Research', organizationId: null }}
                isArchived={false}
                onLeave={onLeave}
            />,
        );

        expect(document.body).toHaveTextContent(
            'Already handled by Research in your personal workspace',
        );
        const link = screen.getByRole('link', { name: 'Research' });
        expect(link).toHaveAttribute('href', '/agents/agent-1');
        expect(link).toHaveAttribute('rel', 'noreferrer');
        expect(link).not.toHaveAttribute('data-workspace-link');

        const clicked = fireEvent.click(link);

        expect(clicked).toBe(false);
        expect(onLeave).toHaveBeenCalledTimes(1);
        expect(navigateToWorkspacePage).toHaveBeenCalledWith(
            { kind: 'personal' },
            '/agents/agent-1',
        );
    });

    it('names the Organization of the Agent and leads into it', () => {
        render(
            <RosterFilledLaneNote
                filledBy={{ agentId: 'agent-1', name: 'Research', organizationId: 'org-garden' }}
                isArchived={false}
            />,
        );

        expect(document.body).toHaveTextContent('Already handled by Research in Garden Club');
        expect(screen.getByRole('link', { name: 'Research' })).toHaveAttribute(
            'href',
            '/org/garden-club/agents/agent-1',
        );
    });

    it('says another organization, with no link, when the person cannot open it', () => {
        render(
            <RosterFilledLaneNote
                filledBy={{ agentId: 'agent-1', name: 'Research', organizationId: 'org-elsewhere' }}
                isArchived={false}
            />,
        );

        expect(document.body).toHaveTextContent(
            'Already handled by Research in another organization',
        );
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('says the Agent is archived and leads to the archived list of this workspace', () => {
        const onLeave = vi.fn();
        render(
            <RosterFilledLaneNote
                filledBy={{ agentId: 'agent-1', name: 'Research', organizationId: null }}
                isArchived
                onLeave={onLeave}
            />,
        );

        expect(document.body).toHaveTextContent('Already handled by Research, which is archived');
        const link = screen.getByRole('link', { name: 'Research' });
        expect(link).toHaveAttribute('href', '/agents/archived');
        expect(link).toHaveAttribute('data-workspace-link');

        fireEvent.click(link);

        expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('says nothing about another organization while the Organizations are loading', () => {
        organizationsLoad.isLoading = true;
        render(
            <RosterFilledLaneNote
                filledBy={{ agentId: 'agent-1', name: 'Research', organizationId: 'org-elsewhere' }}
                isArchived={false}
            />,
        );

        expect(document.body).not.toHaveTextContent('another organization');
    });
});
