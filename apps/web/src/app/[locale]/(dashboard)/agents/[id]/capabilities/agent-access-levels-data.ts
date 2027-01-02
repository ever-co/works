import { loadAccessLevels } from '@/lib/access-levels-data';
import type { AgentAccessLevelRow } from '@/components/agents/agent-access-levels.shared';

/** Access-level rows for the Capabilities page (AW-15), with this agent's current level each. */
export async function loadAgentAccessLevels(agentId: string): Promise<AgentAccessLevelRow[]> {
    return loadAccessLevels({ scopeType: 'agent', scopeId: agentId });
}
