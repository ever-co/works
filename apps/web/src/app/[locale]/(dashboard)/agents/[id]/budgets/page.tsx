import { notFound } from 'next/navigation';
import { agentsAPI, type AgentBudgetSnapshot } from '@/lib/api/agents';
import { ApiResponseError } from '@/lib/api/server-api';
import { AgentBudgetsClient } from '@/components/agents/AgentBudgetsClient';
import { AgentFleetUsageRows } from '@/components/agents/AgentFleetUsageRows';
import { readFleetFeatureFlags } from '@/lib/fleet-flags';

type Params = Promise<{ id: string; locale: string }>;

interface BudgetRead {
    budget: AgentBudgetSnapshot | null;
    ownerOnly: boolean;
}

/**
 * Only the owner reads an Agent's budget: the API answers 404 to a member
 * who can read the Agent itself, and no retry changes that.
 */
async function readBudget(id: string): Promise<BudgetRead> {
    try {
        return { budget: await agentsAPI.getBudget(id), ownerOnly: false };
    } catch (error) {
        const refusedForViewer = error instanceof ApiResponseError && error.statusCode === 404;
        return { budget: null, ownerOnly: refusedForViewer };
    }
}

/**
 * Agents/Skills/Tasks PR #1019 follow-up — FU-4.
 *
 * Per-Agent spend rollup. Server-fetches the budget from the FU-2
 * endpoint and renders a current-period progress bar + 30-day total.
 * When `capCents` is null (Agent without an explicit budget cap), the
 * progress bar is hidden and the panel renders the running total
 * with a "no cap configured" hint.
 */
export default async function AgentBudgetsPage({ params }: { params: Params }) {
    const { id } = await params;
    const agent = await agentsAPI.get(id);
    if (!agent) notFound();

    const { budget, ownerOnly } = await readBudget(id);

    // FL-20 P2 (spec FR-14, FR-15): the Agent's fleet work per computer, at list price.
    const fleetUsage =
        readFleetFeatureFlags(['FLEET_USAGE_SCAN_ENABLED'] as const).FLEET_USAGE_SCAN_ENABLED ===
        true;

    return (
        <>
            <AgentBudgetsClient agentId={id} initial={budget} ownerOnly={ownerOnly} />
            {fleetUsage && (
                <div className="px-6 pb-6 max-w-screen-2xl mx-auto">
                    <AgentFleetUsageRows agentId={id} />
                </div>
            )}
        </>
    );
}
