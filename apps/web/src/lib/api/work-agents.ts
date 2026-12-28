import 'server-only';
import type { RecordListView } from '../record-visibility';
import { agentsAPI, type Agent, type ListAgentsQuery, type ListAgentsResponse } from './agents';

const PAGE_SIZE = 50;

const NO_PAGE: ListAgentsResponse = { data: [], meta: { total: 0, limit: PAGE_SIZE, offset: 0 } };

export interface WorkAgents {
    agents: Agent[];
    /** May exceed `agents.length`: at most one page of each kind is read. */
    total: number;
    /** Which of `agents` are ASSIGNED (detachable) rather than pinned by scope. */
    assignedAgentIds: string[];
    /** Neither kind could be read, so nobody knows whether there are Agents. */
    failed: boolean;
}

export type WorkAgentsFilter = Pick<ListAgentsQuery, 'statuses' | 'scope' | 'search'>;

/**
 * The Agents on one Work. That is two populations: Agents PINNED to it by scope, and Agents
 * ASSIGNED to it through their `targets`. A read that fails counts as no Agents of its kind.
 * Without a `view` these are the person's own Agents. `filter` narrows both.
 */
export async function listAgentsOfWork(
    workId: string,
    view?: RecordListView,
    filter: WorkAgentsFilter = {},
): Promise<WorkAgents> {
    const { statuses, scope, search } = filter;
    const common = { statuses, search, view, limit: PAGE_SIZE };
    // A pinned Agent has the scope of the Work, so another scope leaves only the assigned ones.
    const leavesOutPinned = scope !== undefined && scope !== 'work';
    const [pinnedPage, assignedPage] = await Promise.all([
        leavesOutPinned
            ? NO_PAGE
            : agentsAPI.list({ ...common, scope: 'work', workId }).catch(() => null),
        agentsAPI.list({ ...common, scope, assignedWorkId: workId }).catch(() => null),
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
        failed: pinnedPage === null && assignedPage === null,
    };
}
