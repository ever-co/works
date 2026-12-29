import type { AgentTarget } from '../entities/agent.entity';
import type { AgentMembershipTargetType } from '../entities/agent-membership.entity';

export interface AgentMembershipRow {
    targetType: AgentMembershipTargetType;
    targetId: string | null;
}

/** The rows an Agent's targets stand for. "Everything I own" is no row of its own. */
export function membershipRowsOf(targets: AgentTarget[] | null | undefined): AgentMembershipRow[] {
    const rows: AgentMembershipRow[] = [];
    for (const target of targets ?? []) {
        if (target.type === 'wildcard') continue;
        rows.push({ targetType: target.type, targetId: target.id ?? null });
    }
    return rows;
}
