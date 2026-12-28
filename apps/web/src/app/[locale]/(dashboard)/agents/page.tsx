import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecordViewTabs } from '@/components/record-visibility';
import { parseRecordTab, withRecordTab, type RecordListView } from '@/lib/record-visibility';
import { getTranslations } from 'next-intl/server';
import { agentsAPI, type Agent } from '@/lib/api/agents';
import type { AstTemplateEntry } from '@/lib/api/agent-templates';
import { fetchAgentTemplateCatalog } from '@/lib/api/agent-templates.server';
import { AgentsList } from '@/components/agents';
import { ListFilterNotice } from '@/components/common/ListFilterNotice';
import { workAPI } from '@/lib/api';
import { isUuid } from '@/lib/api/app-runtime-bff';
import { listAgentsOfWork } from '@/lib/api/work-agents';
import { ROUTES } from '@/lib/constants';
import { AgentsPageTabs } from '@/components/agents/AgentsPageTabs';
import { AgentsHubTabs } from '@/components/agents/AgentsHubTabs';
import { AgentsHashRedirect } from '@/components/agents/AgentsHashRedirect';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.agentsPage');
    return { title: t('title') };
}

async function readAgents(view: RecordListView, workId?: string): Promise<Agent[]> {
    if (workId) {
        const { agents } = await listAgentsOfWork(workId, view);
        return agents;
    }
    const page = await agentsAPI.list({ limit: 50, view }).catch(() => null);
    return page?.data ?? [];
}

/** The Work named by `?workId=`; `null` leaves the list as it is. */
async function findFilterWork(workId: string | string[] | undefined) {
    if (!isUuid(workId)) return null;
    const answer = await workAPI.get(workId).catch(() => null);
    return answer?.work ?? null;
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 5. `/agents` catalog page.
 * Server-fetches the user's Agent list + the agent-template catalog
 * once. Both fetches are defensive (`.catch`) so a flaky API / cold
 * catalog renders the empty-state surface (and fallback chips)
 * instead of a 500.
 *
 * agent-prompt-first-creation — the catalog feeds the quick-pick chips
 * + `View All` panel below the prompt composer; the user's existing
 * Agents are surfaced as "Your templates" (spec FR-29, Q2 default).
 *
 * Navigation consolidation (`docs/specs/features/navigation-consolidation`
 * §3.5) once hosted the **Skills catalog** here as a `#skills` block below the
 * Agent grid, which is why this page used to read the four Skills query
 * params. The Activity merge moved Skills to a sub-tab of its own
 * (`/agents/skills`, `AgentsHubTabs`), so this page is back to ONE job and one
 * round of fetches — and `AgentsHashRedirect` still catches the old
 * `/agents#skills` links.
 */
export default async function AgentsPage({
    searchParams,
}: {
    /**
     * Record visibility (EW-P1-3) list tab: `?tab=mine|shared|organization`.
     * `?workId=` keeps the Agents of one Work in each tab.
     */
    searchParams: Promise<{ tab?: string | string[]; workId?: string | string[] }>;
}) {
    const query = await searchParams;
    const tab = parseRecordTab(query.tab);
    const work = await findFilterWork(query.workId);
    const [agents, templates] = await Promise.all([
        readAgents(tab, work?.id),
        fetchAgentTemplateCatalog('agent').catch(() => [] as AstTemplateEntry[]),
    ]);
    const t = await getTranslations('dashboard.agentsPage.ofWork');
    let emptyFilterText: string | undefined;
    if (work) {
        emptyFilterText = t('empty', { work: work.name });
    }

    // "Your templates" — the user's existing Agents as reusable
    // starting points. Until an explicit save-as-template flow ships,
    // this derives directly from the Agent list (spec Q2 default).
    const userTemplates: AstTemplateEntry[] = agents.map((a) => ({
        slug: a.slug,
        title: a.name,
        description: a.title ?? a.capabilities ?? '',
        iconName: a.avatarIcon ?? undefined,
    }));

    // Agents hub: the top strip (Teams | Agents | Archived) plus this tab's own
    // sub-strip (Agents | Skills | Activity) above the catalog.
    return (
        <div className="w-full">
            <AgentsPageTabs active="agents" />
            <AgentsHubTabs active="agents" />
            <AgentsHashRedirect />
            {work && (
                <ListFilterNotice
                    text={t('notice', { work: work.name })}
                    clearHref={withRecordTab(ROUTES.DASHBOARD_AGENTS, tab)}
                    clearLabel={t('showAll')}
                />
            )}
            <Suspense fallback={null}>
                <RecordViewTabs />
            </Suspense>
            <AgentsList
                key={`${work?.id}-${tab}`}
                agents={agents}
                templates={templates}
                userTemplates={userTemplates}
                emptyFilterText={emptyFilterText}
            />
        </div>
    );
}
