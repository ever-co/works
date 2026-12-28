import 'server-only';
import type {
    AutonomyGrantWriteInput,
    RailRefusalDto,
    RailRefusalListDto,
    ReadinessDto,
    ResolvedLadder,
    SafetyOverviewDto,
} from '@ever-works/contracts';
import { serverFetch, serverMutation } from './server-api';
import type { RefusalFilters } from './safety.shared';

/** Safety rails and the trust ladder: web client for the `api/safety` controller. */
const BASE = '/safety';

const DAY_MS = 24 * 60 * 60 * 1000;

function agentQuery(agentId?: string): string {
    if (!agentId) return '';
    return `?${new URLSearchParams({ agentId })}`;
}

function refusalQuery(filters: RefusalFilters, cursor?: string): string {
    const from = new Date(Date.now() - filters.days * DAY_MS);
    const params = new URLSearchParams({ from: from.toISOString() });
    if (filters.railId) params.set('railId', filters.railId);
    if (filters.category) params.set('category', filters.category);
    if (filters.agentId) params.set('agentId', filters.agentId);
    if (cursor) params.set('cursor', cursor);
    return params.toString();
}

export const safetyAPI = {
    overview: (): Promise<SafetyOverviewDto> => serverFetch(`${BASE}/overview`),

    ladder: (agentId?: string): Promise<ResolvedLadder> =>
        serverFetch(`${BASE}/ladder${agentQuery(agentId)}`),

    readiness: async (): Promise<ReadinessDto[]> => {
        const response = await serverFetch<{ readiness: ReadinessDto[] }>(`${BASE}/readiness`);
        return response.readiness;
    },

    refusals: (filters: RefusalFilters, cursor?: string): Promise<RailRefusalListDto> =>
        serverFetch(`${BASE}/refusals?${refusalQuery(filters, cursor)}`),

    refusalGroup: async (collapseKey: string): Promise<RailRefusalDto[]> => {
        const key = encodeURIComponent(collapseKey);
        const response = await serverFetch<{ items: RailRefusalDto[] }>(`${BASE}/refusals/${key}`);
        return response.items;
    },

    setRung: (input: AutonomyGrantWriteInput): Promise<ResolvedLadder> =>
        serverMutation({
            endpoint: `${BASE}/ladder`,
            data: input,
            method: 'PUT',
            wrapInData: false,
        }),

    revertRung: (grantId: string, agentId?: string): Promise<ResolvedLadder> =>
        serverMutation({
            endpoint: `${BASE}/ladder/${encodeURIComponent(grantId)}${agentQuery(agentId)}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        }),
};
