import 'server-only';
import type {
    RunCalendarMonth,
    RunLedgerPage,
    RunReceipt,
    RunWindowStats,
} from '@ever-works/contracts';
import { runsWindowParams, type RunsWindowQuery } from './runs.shared';
import { serverFetch } from './server-api';

/**
 * Runs ledger + run receipt (AW-09) — server-side client for `GET /api/runs*`.
 *
 * `serverFetch` forwards the session and the selected workspace scope, so
 * every read is the caller's own runs in the active Organization; nothing
 * here can name another user or Organization.
 */

export { runsWindowParams, type RunsWindowQuery };

export interface RunsListQuery extends RunsWindowQuery {
    limit?: number;
    cursor?: string;
}

function withQuery(path: string, params: URLSearchParams): string {
    const qs = params.toString();
    return qs ? `${path}?${qs}` : path;
}

export const runsAPI = {
    list: async (query: RunsListQuery = {}): Promise<RunLedgerPage> => {
        const params = runsWindowParams(query);
        if (query.limit != null) params.set('limit', String(query.limit));
        if (query.cursor) params.set('cursor', query.cursor);
        return serverFetch<RunLedgerPage>(withQuery('/runs', params), { method: 'GET' });
    },

    stats: async (query: RunsWindowQuery = {}): Promise<RunWindowStats> => {
        return serverFetch<RunWindowStats>(withQuery('/runs/stats', runsWindowParams(query)), {
            method: 'GET',
        });
    },

    calendar: async (month: string, query: RunsWindowQuery = {}): Promise<RunCalendarMonth> => {
        const params = runsWindowParams({ timezone: query.timezone, filters: query.filters });
        params.set('month', month);
        return serverFetch<RunCalendarMonth>(withQuery('/runs/calendar', params), {
            method: 'GET',
        });
    },

    receipt: async (runId: string): Promise<RunReceipt> => {
        return serverFetch<RunReceipt>(`/runs/${encodeURIComponent(runId)}/receipt`, {
            method: 'GET',
        });
    },
};
