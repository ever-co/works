import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A list of the settings that could not be read must not look like an empty one: somebody who
 * reads "No API keys yet" makes new keys while the old ones are still there.
 */

const { reads, refresh } = vi.hoisted(() => ({
    reads: {
        apiKeys: vi.fn(),
        integrationKeys: vi.fn(),
        organizations: vi.fn(),
        addresses: vi.fn(),
        connections: vi.fn(),
        channels: vi.fn(),
        teams: vi.fn(),
        orgChart: vi.fn(),
        agents: vi.fn(),
    },
    refresh: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({ refresh }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/api/api-keys', () => ({
    apiKeysAPI: {
        list: reads.apiKeys,
        listIntegration: reads.integrationKeys,
        mcpServer: async () => ({ url: null }),
    },
}));
vi.mock('@/lib/api/teams', () => ({
    teamsAPI: {
        findOrganizations: reads.organizations,
        list: reads.teams,
        orgChart: reads.orgChart,
    },
}));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { list: reads.agents } }));
vi.mock('@/lib/api/missions', () => ({ missionsAPI: { list: async () => [] } }));
vi.mock('@/lib/api/work', () => ({ workAPI: { getAll: async () => ({ works: [] }) } }));
vi.mock('@/lib/api/work-proposals', () => ({ workProposalsAPI: { list: async () => [] } }));
vi.mock('@/lib/api/free-seats', () => ({ getFreeSeats: async () => null }));
vi.mock('@/lib/api/agent-templates.server', () => ({ fetchAgentTemplateCatalog: async () => [] }));
vi.mock('@/app/actions/agents', () => ({ createAgentAction: vi.fn() }));
vi.mock('@/components/agents', () => ({ NewAgentDialog: () => <p>new agent form</p> }));
vi.mock('@/lib/api/email-addresses', () => ({ emailAddressesAPI: { list: reads.addresses } }));
vi.mock('@/lib/api/mcp-connections', () => ({ mcpConnectionsAPI: { list: reads.connections } }));
vi.mock('@/lib/api/notification-channels', () => ({
    notificationChannelsAPI: { list: reads.channels },
}));
vi.mock('@/app/actions/api-keys', () => ({}));
vi.mock('@/app/actions/email-addresses', () => ({}));
vi.mock('@/app/actions/mcp-connections', () => ({}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/components/settings/AddEmailAddressWizard', () => ({
    AddEmailAddressWizard: () => null,
}));
vi.mock('@/components/settings/NotificationChannelsSettings', () => ({
    NotificationChannelsSettings: () => <p>channels list</p>,
}));
vi.mock('@/components/teams/NewTeamDialog', () => ({ NewTeamDialog: () => <p>new team form</p> }));

import NewAgentPage from '../agents/new/page';
import NewTeamPage from '../teams/new/page';
import ApiKeysSettingsPage from './api-keys/page';
import ConnectionsSettingsPage from './connections/page';
import NotificationChannelsPage from './integrations/channels/page';
import EmailAddressesPage from './integrations/emails/page';

const failed = () => Promise.reject(new Error('the server did not answer'));
const LAPTOP_KEY = { id: 'k1', name: 'Laptop', keyPrefix: 'ew_live_1', createdAt: '2026-12-01' };

function openApiKeys(params: Record<string, string> = {}) {
    return ApiKeysSettingsPage({ searchParams: Promise.resolve(params) });
}

describe('a list of the settings that could not be read', () => {
    beforeEach(() => {
        refresh.mockClear();
        reads.apiKeys.mockResolvedValue([]);
        reads.integrationKeys.mockResolvedValue([]);
        reads.organizations.mockResolvedValue([]);
    });
    afterEach(cleanup);

    it('says so on the API keys page, for the failed list only, and can still make a key', async () => {
        reads.apiKeys.mockImplementation(failed);

        render(await openApiKeys());

        expect(screen.getByRole('alert')).toHaveTextContent('apiKeys');
        expect(screen.getAllByText('empty')).toHaveLength(1);
        expect(screen.getAllByRole('button', { name: 'create' })[0]).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'tryAgain' }));
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('shows the keys once the page was read again', async () => {
        reads.apiKeys.mockImplementation(failed);
        const { rerender } = render(await openApiKeys());
        reads.apiKeys.mockResolvedValue([LAPTOP_KEY]);

        rerender(await openApiKeys());

        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('Laptop')).toBeInTheDocument();
    });

    it('says that the Organizations are missing in the dialog for an integration key', async () => {
        reads.organizations.mockResolvedValue(null);

        render(await openApiKeys({ new: 'integration' }));

        expect(screen.getByRole('alert')).toHaveTextContent('organizations');
        expect(screen.queryByText('dialog.noOrganizations')).toBeNull();
    });

    it.each([
        ['emailAddresses', reads.addresses, () => EmailAddressesPage()],
        ['connections', reads.connections, () => ConnectionsSettingsPage()],
        ['channels', reads.channels, () => NotificationChannelsPage()],
    ])('says so for the list of %s', async (list, read, openPage) => {
        read.mockImplementation(failed);

        render(await openPage());

        expect(screen.getByRole('alert')).toHaveTextContent(list);
        expect(screen.queryByText('empty')).toBeNull();
        expect(screen.queryByText('channels list')).toBeNull();
    });

    it('does not send somebody who wants a team to make an Organization first', async () => {
        reads.organizations.mockResolvedValue(null);

        render(await NewTeamPage());

        expect(screen.getByRole('alert')).toHaveTextContent('organizations');
        expect(screen.queryByTestId('teams-no-org')).toBeNull();
    });

    it.each([
        ['teams', reads.teams, 'new team form', () => NewTeamPage()],
        ['agents', reads.agents, 'new team form', () => NewTeamPage()],
        ['teams', reads.teams, 'new agent form', () => NewAgentPage()],
        ['orgChart', reads.orgChart, 'new agent form', () => NewAgentPage()],
    ])('names the choices that are missing: %s in the %s', async (list, read, form, openPage) => {
        reads.organizations.mockResolvedValue([{ id: 'org-1', displayName: 'Acme' }]);
        reads.teams.mockResolvedValue([]);
        reads.agents.mockResolvedValue({ data: [] });
        reads.orgChart.mockResolvedValue({ agents: [] });
        read.mockImplementation(failed);

        render(await openPage());

        expect(screen.getByRole('alert')).toHaveTextContent(list);
        expect(screen.getByText(form)).toBeInTheDocument();
    });
});
