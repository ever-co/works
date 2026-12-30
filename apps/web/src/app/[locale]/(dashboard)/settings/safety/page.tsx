import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { RefusalLog } from '@/components/safety/RefusalLog';
import type { AgentName } from '@/components/safety/refusals.shared';
import { SafeModeBanner } from '@/components/safety/SafeModeBanner';
import { TRUST_LADDER_ANCHOR } from '@/components/safety/safety-anchors';
import { SafetyGuarantees } from '@/components/safety/SafetyGuarantees';
import { SafetyPanelError } from '@/components/safety/SafetyPanelError';
import { TrustLadderTable } from '@/components/safety/TrustLadderTable';
import { agentsAPI } from '@/lib/api/agents';
import { safetyAPI } from '@/lib/api/safety';
import { DEFAULT_REFUSAL_FILTERS } from '@/lib/api/safety.shared';

/** The most Agents the API lists at once. The filter of the log searches for any other one. */
const AGENT_NAMES = 200;

interface LoadedAgents {
    agents: AgentName[];
    hasMore: boolean;
}

const NO_AGENTS: LoadedAgents = { agents: [], hasMore: false };

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.settings.safety');
    return { title: t('title') };
}

function loadedOrNull<T>(result: PromiseSettledResult<T>): T | null {
    if (result.status === 'rejected') return null;
    return result.value;
}

async function loadAgents(): Promise<LoadedAgents> {
    const { data, meta } = await agentsAPI.list({ limit: AGENT_NAMES });
    const agents = data.map(({ id, name }) => ({ id, name }));
    return { agents, hasMore: meta.total > agents.length };
}

/**
 * Settings → Safety: what the platform enforces, the workspace's trust ladder and what was
 * stopped. The parts are read side by side and each one fails on its own, so a log that can't
 * be read never takes the ladder away.
 */
export default async function SafetySettingsPage() {
    const t = await getTranslations('dashboard.settings.safety');
    const results = await Promise.allSettled([
        safetyAPI.overview(),
        safetyAPI.readiness(),
        safetyAPI.refusals(DEFAULT_REFUSAL_FILTERS),
        loadAgents(),
    ]);
    const overview = loadedOrNull(results[0]);
    const readiness = loadedOrNull(results[1]);
    const refusals = loadedOrNull(results[2]);
    const { agents, hasMore } = loadedOrNull(results[3]) ?? NO_AGENTS;
    const ladder = overview?.ladder.data ?? null;
    const isReadOnly = overview !== null && !overview.canEdit;

    return (
        <div className="space-y-8">
            <header>
                <h2 className="text-xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h2>
                <p className="mt-1 text-sm text-text-muted dark:text-text-muted-dark">
                    {t('subtitle')}
                </p>
            </header>
            {overview?.safeMode && <SafeModeBanner />}
            <SafetyGuarantees />
            <section
                id={TRUST_LADDER_ANCHOR}
                aria-labelledby="safety-ladder"
                className="scroll-mt-20 space-y-3"
            >
                <h3
                    id="safety-ladder"
                    className="text-base font-semibold text-text dark:text-text-dark"
                >
                    {t('ladder.title')}
                </h3>
                <div className="space-y-1 text-sm text-text-muted dark:text-text-muted-dark">
                    <p>{t('ladder.subtitle')}</p>
                    <p>{t('ladder.notEnforcedNote')}</p>
                    <p>{t('ladder.heldNote')}</p>
                </div>
                {isReadOnly && (
                    <p
                        className="rounded-lg border border-border px-4 py-3 text-sm text-text dark:border-border-dark dark:text-text-dark"
                        data-testid="safety-read-only"
                    >
                        {t('ownerOnly')}
                    </p>
                )}
                {overview && ladder ? (
                    <TrustLadderTable
                        ladder={ladder}
                        readiness={readiness}
                        workspaceScopeId={overview.workspaceScopeId}
                        canEdit={overview.canEdit}
                    />
                ) : (
                    <SafetyPanelError message={t('ladder.loadError')} />
                )}
            </section>
            <RefusalLog loaded={refusals} agents={agents} hasMoreAgents={hasMore} />
        </div>
    );
}
