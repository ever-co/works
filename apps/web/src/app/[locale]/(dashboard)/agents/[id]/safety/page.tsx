import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AgentSafetyNotes, AgentSafetyTab } from '@/components/agents/AgentSafetyTab';
import { SafeModeBanner } from '@/components/safety/SafeModeBanner';
import { SafetyPanelError } from '@/components/safety/SafetyPanelError';
import { agentsAPI } from '@/lib/api/agents';
import { safetyAPI } from '@/lib/api/safety';

type Params = Promise<{ id: string; locale: string }>;

async function readLadders(agentId: string) {
    const [overview, ladder] = await Promise.all([
        safetyAPI.overview().catch(() => null),
        safetyAPI.ladder(agentId).catch(() => null),
    ]);
    const workspaceLadder = overview?.ladder.data ?? null;
    if (!overview || !workspaceLadder || !ladder) return null;
    return { ladder, workspaceLadder, canEdit: overview.canEdit };
}

/**
 * Agent → Safety: the trust ladder of this one agent, starting from the workspace's. Nothing is
 * shown unless both were read, because a half answer could look looser than the real one.
 */
export default async function AgentSafetyPage({ params }: { params: Params }) {
    const { id } = await params;
    const agent = await agentsAPI.get(id);
    if (!agent) notFound();

    const [t, tSafety, ladders] = await Promise.all([
        getTranslations('dashboard.agentsPage.safetyTab'),
        getTranslations('dashboard.settings.safety'),
        readLadders(id),
    ]);

    return (
        <div className="mx-auto max-w-screen-2xl space-y-4 px-6 py-6">
            <h2 className="text-base font-semibold text-text dark:text-text-dark">
                {t('title', { agent: agent.name })}
            </h2>
            <AgentSafetyNotes agentId={agent.id} agentName={agent.name} />
            {ladders?.ladder.safeMode && <SafeModeBanner />}
            {ladders && !ladders.canEdit && (
                <p
                    className="rounded-lg border border-border px-4 py-3 text-sm text-text dark:border-border-dark dark:text-text-dark"
                    data-testid="safety-read-only"
                >
                    {tSafety('ownerOnly')}
                </p>
            )}
            {ladders ? (
                <AgentSafetyTab
                    agentId={agent.id}
                    agentName={agent.name}
                    ladder={ladders.ladder}
                    workspaceLadder={ladders.workspaceLadder}
                    canEdit={ladders.canEdit}
                />
            ) : (
                <SafetyPanelError message={tSafety('ladder.loadError')} />
            )}
        </div>
    );
}
