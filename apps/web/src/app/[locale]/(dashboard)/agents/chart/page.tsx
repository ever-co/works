import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Building2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { teamsAPI } from '@/lib/api/teams';
import { PageListLoadFailed } from '@/components/common/ListLoadFailed';
import { OrgChartClient } from '@/components/teams/OrgChartClient';
import { TextArrow } from '@/components/ui/text-arrow';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.agentsChartPage');
    return { title: t('title') };
}

/**
 * Agents Chart — `/agents/chart` (navigation consolidation,
 * `docs/specs/features/navigation-consolidation` §3.6).
 *
 * The org chart with human members stripped: reached from the "Agents Chart"
 * CTA on the Agents tab, it answers "how are my *Agents* organised?" without
 * the people rows the Teams tab's Org Chart deliberately includes. Teams still
 * group agents and `reportsToAgentId` chains still nest — all of that lives in
 * `buildOrgTree`, which is untouched; the only difference is `members: []` in
 * the payload handed to the shared renderer.
 *
 * Same active-org resolution as `/teams/org-chart`, `orgs[0]` from the user's
 * Tenant, and the same rule for a failed read: the page says so and offers to
 * try again, never that there is nothing to chart.
 */
export default async function AgentsChartPage() {
    const t = await getTranslations('dashboard.agentsChartPage');
    const orgs = await teamsAPI.findOrganizations();

    if (orgs?.length === 0) {
        const tTeams = await getTranslations('dashboard.teamsPage');
        return (
            <div
                data-testid="agents-chart-no-org"
                className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border/60 dark:border-border-dark/60 px-6 py-16 text-center"
            >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-info/20 bg-info/10">
                    <Building2 className="h-5 w-5 text-info" strokeWidth={1.5} />
                </div>
                <p className="max-w-md text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('noOrg')}
                </p>
                <Link
                    href={ROUTES.DASHBOARD}
                    className="rounded-md border border-border dark:border-border-dark px-3 py-1.5 text-sm text-text dark:text-text-dark transition-colors hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark"
                >
                    {tTeams('noOrg.cta')}
                </Link>
            </div>
        );
    }

    const org = orgs?.[0];
    const payload = org ? await teamsAPI.orgChart(org.id) : null;
    // Human members dropped before the tree is built, so they cannot surface
    // as cards or widen a team's row. Teams with only humans still render —
    // they are part of how the Agents are organised.
    const agentsOnly = payload ? { ...payload, members: [] } : null;
    const isEmpty = agentsOnly?.agents.length === 0;

    return (
        <div className="w-full space-y-5">
            <Link
                href={ROUTES.DASHBOARD_AGENTS}
                className="text-xs text-text-muted hover:text-text"
            >
                <TextArrow to="back" /> {t('backToAgents')}
            </Link>
            <div>
                <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h1>
                <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                    {org && `${org.displayName} — `}
                    {t('subtitle')}
                </p>
            </div>
            {!agentsOnly && <PageListLoadFailed list="orgChart" />}
            {isEmpty && (
                <div
                    data-testid="agents-chart-empty"
                    className="rounded-xl border border-dashed border-border/60 dark:border-border-dark/60 px-6 py-16 text-center"
                >
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('empty')}
                    </p>
                </div>
            )}
            {agentsOnly && !isEmpty && <OrgChartClient payload={agentsOnly} />}
        </div>
    );
}
