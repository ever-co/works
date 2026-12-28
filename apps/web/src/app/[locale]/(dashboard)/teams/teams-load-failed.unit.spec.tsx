import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentsChartPage from '../agents/chart/page';
import OrgChartPage from './org-chart/page';
import TeamsPage from './page';

/** A read that failed must not look like an account without an Organization, teams or Agents. */

const { findOrganizations, list, orgChart } = vi.hoisted(() => ({
    findOrganizations: vi.fn(),
    list: vi.fn(),
    orgChart: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}));
vi.mock('next-intl/server', () => ({
    getLocale: async () => 'en',
    getTranslations: async () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/lib/api/teams', () => ({ teamsAPI: { findOrganizations, list, orgChart } }));
vi.mock('@/components/agents/AgentsPageTabs', () => ({ TeamsPageTabs: () => null }));
vi.mock('@/components/teams/OrgChartClient', () => ({
    OrgChartClient: () => <div data-testid="chart" />,
}));
vi.mock('@/components/help/HelpLink', () => ({ HelpLink: () => null }));

const ACME = { id: 'o1', slug: 'acme', displayName: 'Acme' };
const EMPTY_CHART = { teams: [], agents: [], members: [] };

describe('the teams page', () => {
    beforeEach(() => {
        findOrganizations.mockReset().mockResolvedValue([ACME]);
        list.mockReset().mockResolvedValue([]);
    });

    it('does not offer a first Organization when the Organizations could not be read', async () => {
        findOrganizations.mockResolvedValue(null);
        render(await TeamsPage());

        expect(screen.getByRole('alert')).toHaveTextContent('teams');
        expect(screen.queryByTestId('teams-no-org')).toBeNull();
    });

    it('does not say that there are no teams when they could not be read', async () => {
        list.mockRejectedValue(new Error('down'));
        render(await TeamsPage());

        expect(screen.getByRole('alert')).toHaveTextContent('teams');
        expect(screen.queryByTestId('teams-empty')).toBeNull();
    });

    it('keeps both first steps for somebody who has nothing yet', async () => {
        const { unmount } = render(await TeamsPage());
        expect(screen.getByTestId('teams-empty')).toBeInTheDocument();
        unmount();

        findOrganizations.mockResolvedValue([]);
        render(await TeamsPage());
        expect(screen.getByTestId('teams-no-org')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe.each([
    { name: 'the org chart', page: OrgChartPage, prefix: 'org-chart' },
    { name: 'the Agents chart', page: AgentsChartPage, prefix: 'agents-chart' },
])('$name', ({ page, prefix }) => {
    beforeEach(() => {
        findOrganizations.mockReset().mockResolvedValue([ACME]);
        orgChart.mockReset().mockResolvedValue(EMPTY_CHART);
    });

    it('says that it could not be read when the Organizations or the chart fail', async () => {
        orgChart.mockResolvedValue(null);
        const { unmount } = render(await page());
        expect(screen.getByRole('alert')).toHaveTextContent('orgChart');
        expect(screen.queryByTestId(`${prefix}-empty`)).toBeNull();
        unmount();

        findOrganizations.mockResolvedValue(null);
        render(await page());
        expect(screen.getByRole('alert')).toHaveTextContent('orgChart');
        expect(screen.queryByTestId(`${prefix}-no-org`)).toBeNull();
    });

    it('still says that there is nothing to chart when that is so', async () => {
        render(await page());

        expect(screen.getByTestId(`${prefix}-empty`)).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
