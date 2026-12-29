import { notFound } from 'next/navigation';
import { agentsAPI } from '@/lib/api/agents';
import { teamsAPI } from '@/lib/api/teams';
import { pluginsAPI } from '@/lib/api/plugins';
import { environmentsAPI } from '@/lib/api/environments';
import { modelAccountsAPI } from '@/lib/api/model-accounts';
import { modelPoliciesAPI, type WorkspaceModelPolicy } from '@/lib/api/model-policies';
import {
    AgentSettingsClient,
    type AgentSettingsOrganization,
} from '@/components/agents/AgentSettingsClient';
import { AgentReposCard } from '@/components/agents/AgentReposCard';
import { agentAiProviders } from '@/components/agents/agent-ai-providers';
import { repoConnectionsAPI } from '@/lib/api/repo-connections';
import { requestBrowserTimezone } from '@/lib/request-browser-timezone';
import type { Agent } from '@/lib/api/agents';
import type { Team } from '@/lib/api/teams';
import type { ModelProviderView, ModelSelection } from '@ever-works/contracts';

/** Null when the workspace has no default model, undefined when it could not be read. */
function workspaceModelOf(
    defaults: WorkspaceModelPolicy | null,
): ModelSelection | null | undefined {
    if (defaults === null) return undefined;
    return defaults.policy?.primaryModel ?? null;
}

/** Nothing for an Agent of a Work: the Work can hold a key of its own, which this list leaves out. */
function providersWithKnownKeys(agent: Agent, installed: ModelProviderView[]): ModelProviderView[] {
    if (agent.workId) return [];
    return installed;
}

export default async function AgentSettingsPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const agent = await agentsAPI.get(id, await requestBrowserTimezone());
    if (!agent) notFound();

    // Teams & Companies spec §4.3 — Organization card context. Active-org
    // resolution v1: orgs[0]. Every fetch is defensive so a flaky Teams
    // API never 500s the settings page — without an Organization the
    // card simply doesn't render. `currentTeamIds` is derived from the
    // org chart payload (one flat call) instead of N per-team lookups.
    // Runtime picker options. A failed read degrades to an empty list: the
    // picker still accepts a typed provider id, so a flaky plugins API never
    // blocks the settings page.
    const [aiPlugins, modelDefaults, installedProviders] = await Promise.all([
        pluginsAPI.listByCategory('ai-provider').catch(() => []),
        modelPoliciesAPI.workspace().catch(() => null),
        modelAccountsAPI.providers().catch(() => []),
    ]);
    const switchedOn = aiPlugins.map((plugin) => ({
        id: plugin.id,
        name: plugin.name ?? plugin.id,
    }));
    const workspaceModel = workspaceModelOf(modelDefaults);
    const aiProviders = agentAiProviders(switchedOn, installedProviders, [
        agent.aiProviderId,
        workspaceModel?.providerPluginId,
    ]);

    // Environments — published rows only for the Runtime "Environment"
    // picker (server refuses draft assignment with a 422; this filter is
    // the matching UI rule). Failure degrades to an empty list.
    const environments = (await environmentsAPI.list('published').catch(() => [])).map(
        (environment) => ({ id: environment.id, name: environment.name }),
    );

    const orgs = await teamsAPI.listOrganizations().catch(() => []);
    const activeOrg = orgs[0];
    let organization: AgentSettingsOrganization | undefined;
    if (activeOrg) {
        const [teams, chart, agentsResp] = await Promise.all([
            teamsAPI.list(activeOrg.id).catch(() => [] as Team[]),
            teamsAPI.orgChart(activeOrg.id).catch(() => null),
            agentsAPI.list({ limit: 100 }).catch(() => ({
                data: [] as Agent[],
                meta: { total: 0, limit: 100, offset: 0 },
            })),
        ]);
        organization = {
            activeOrgId: activeOrg.id,
            teams: teams.map((team) => ({ id: team.id, label: team.name })),
            currentTeamIds: chart?.agents.find((a) => a.id === agent.id)?.teamIds ?? [],
            agentOptions: agentsResp.data
                .filter((a) => a.id !== agent.id && a.status !== 'archived')
                .map((a) => ({ id: a.id, label: a.name })),
        };
    }

    // Repository registry (Feature G) — attachable registry repos for the
    // "Repositories" card. Defensive: a flaky registry API never 500s the
    // settings page, the card just renders empty.
    const agentRepos = await repoConnectionsAPI.listForAgent(id).catch(() => []);

    return (
        <div className="space-y-6">
            <AgentSettingsClient
                agent={agent}
                organization={organization}
                aiProviders={aiProviders}
                workspaceModel={workspaceModel}
                modelProviders={providersWithKnownKeys(agent, installedProviders)}
                canManageModels={modelDefaults?.canManage ?? false}
                environments={environments}
            />
            <AgentReposCard agentId={id} repos={agentRepos} />
        </div>
    );
}
