import 'server-only';
import type { RecordListView } from '../record-visibility';
import { agentsAPI, type Agent } from './agents';

const PAGE_SIZE = 50;

export interface WorkAgents {
    agents: Agent[];
    /** May exceed `agents.length`: at most one page of each kind is read. */
    total: number;
    /** Which of `agents` are ASSIGNED (detachable) rather than pinned by scope. */
    assignedAgentIds: string[];
}

/**
 * The Agents on one Work. That is two populations: Agents PINNED to it by scope, and Agents
 * ASSIGNED to it through their `targets`. A read that fails counts as no Agents of its kind.
 * Without a `view` these are the person's own Agents.
 */
export async function listAgentsOfWork(workId: string, view?: RecordListView): Promise<WorkAgents> {
    const [pinnedPage, assignedPage] = await Promise.all([
        agentsAPI.list({ scope: 'work', workId, view, limit: PAGE_SIZE }).catch(() => null),
        agentsAPI.list({ assignedWorkId: workId, view, limit: PAGE_SIZE }).catch(() => null),
    ]);
    const pinned = pinnedPage?.data ?? [];
    const assigned = assignedPage?.data ?? [];
    const pinnedIds = new Set(pinned.map((agent) => agent.id));
    const assignedOnly = assigned.filter((agent) => !pinnedIds.has(agent.id));
    const pinnedTotal = pinnedPage?.meta?.total ?? pinned.length;

    return {
        agents: [...pinned, ...assignedOnly],
        // Only the rows merged in can be counted from the assigned page; a capped read shows as
        // the "+N more" row rather than a total the list can't back up.
        total: pinnedTotal + assignedOnly.length,
        assignedAgentIds: assignedOnly.map((agent) => agent.id),
    };
}
