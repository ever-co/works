import type { AgentScope, ListAgentsQuery } from '@/lib/api/agents';
import type { AgentStatus } from '@/lib/api/agents.shared';

/**
 * Find an Agent (`docs/specs/features/agents/spec.md` FR-32, FR-33): the filters of
 * the Agents tab. They live in the address of the page, so a reload keeps them and a
 * link can carry them. Safe on the server and the client (no fetch here).
 */
export const AGENTS_LIST_PAGE_SIZE = 50;

/** The longest search text the API accepts. */
export const AGENTS_SEARCH_MAX = 80;

export const AGENTS_STATUS_PARAM = 'status';
export const AGENTS_SCOPE_PARAM = 'scope';
export const AGENTS_SEARCH_PARAM = 'search';

export const AGENT_STATUS_FILTERS = ['active', 'paused', 'error'] as const;
export type AgentStatusFilter = (typeof AGENT_STATUS_FILTERS)[number];

export const AGENT_SCOPE_FILTERS = ['tenant', 'mission', 'idea', 'work'] as const;

export interface AgentsListFilters {
    /** `null` = every status except archived, which has a tab of its own. */
    status: AgentStatusFilter | null;
    scope: AgentScope | null;
    search: string;
}

export const NO_AGENTS_LIST_FILTERS: AgentsListFilters = { status: null, scope: null, search: '' };

/** An Agent in the middle of a run is still switched on, so "Active" shows it too. */
const STATUSES_OF_FILTER: Record<AgentStatusFilter, AgentStatus[]> = {
    active: ['active', 'running'],
    paused: ['paused'],
    error: ['error'],
};

type ParamValue = string | string[] | null | undefined;

function firstValue(value: ParamValue): string {
    const first = Array.isArray(value) ? value[0] : value;
    return (first ?? '').trim();
}

function oneOf<T extends string>(allowed: readonly T[], value: ParamValue): T | null {
    const wanted = firstValue(value);
    return allowed.find((entry) => entry === wanted) ?? null;
}

/** An unknown value counts as no filter, so an old or mistyped link still opens the list. */
export function parseAgentsListFilters(params: {
    status?: ParamValue;
    scope?: ParamValue;
    search?: ParamValue;
}): AgentsListFilters {
    return {
        status: oneOf(AGENT_STATUS_FILTERS, params.status),
        scope: oneOf(AGENT_SCOPE_FILTERS, params.scope),
        search: firstValue(params.search).slice(0, AGENTS_SEARCH_MAX),
    };
}

export function hasAgentsListFilters(filters: AgentsListFilters): boolean {
    const hasChoice = filters.status !== null || filters.scope !== null;
    return hasChoice || filters.search !== '';
}

/** What two lists share when they show the same choice. */
export function agentsListFiltersKey(filters: AgentsListFilters): string {
    return JSON.stringify([filters.status, filters.scope, filters.search]);
}

/** The address of the same page with these filters. Every other parameter is kept. */
export function agentsListHref(
    pathname: string,
    current: URLSearchParams,
    filters: AgentsListFilters,
): string {
    const params = new URLSearchParams(current.toString());
    const values: Array<[string, string | null]> = [
        [AGENTS_STATUS_PARAM, filters.status],
        [AGENTS_SCOPE_PARAM, filters.scope],
        [AGENTS_SEARCH_PARAM, filters.search],
    ];
    for (const [name, value] of values) {
        if (value) params.set(name, value);
        else params.delete(name);
    }
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
}

export function agentsListQuery(
    filters: AgentsListFilters,
): Pick<ListAgentsQuery, 'statuses' | 'scope' | 'search'> {
    const query: Pick<ListAgentsQuery, 'statuses' | 'scope' | 'search'> = {};
    if (filters.status) query.statuses = STATUSES_OF_FILTER[filters.status];
    if (filters.scope) query.scope = filters.scope;
    if (filters.search) query.search = filters.search;
    return query;
}
