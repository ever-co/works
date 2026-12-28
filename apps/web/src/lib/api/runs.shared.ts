import type {
    RunLedgerFilters,
    RunLedgerGranularity,
    RunLedgerWindowDays,
} from '@ever-works/contracts';

/**
 * Runs ledger (AW-09): the query every `GET /api/runs*` read shares, for the
 * server client and for the browser's own download request.
 */
export interface RunsWindowQuery {
    granularity?: RunLedgerGranularity;
    /** `YYYY-MM-DD` anchor in `timezone`. */
    date?: string;
    /** The last 7, 30 or 90 days instead of the granularity and date. */
    windowDays?: RunLedgerWindowDays;
    timezone?: string;
    filters?: RunLedgerFilters;
}

/** Build the query string for the shared window + filter fields. */
export function runsWindowParams(query: RunsWindowQuery): URLSearchParams {
    const params = new URLSearchParams();
    if (query.granularity) params.set('granularity', query.granularity);
    if (query.date) params.set('date', query.date);
    if (query.windowDays) params.set('windowDays', String(query.windowDays));
    if (query.timezone) params.set('timezone', query.timezone);
    const filters = query.filters ?? {};
    for (const id of filters.agentIds ?? []) params.append('agentId', id);
    for (const kind of filters.triggerKinds ?? []) params.append('kind', kind);
    for (const status of filters.statuses ?? []) params.append('status', status);
    for (const code of filters.failureCodes ?? []) params.append('failureCode', code);
    if (filters.workId) params.set('workId', filters.workId);
    if (filters.missionId) params.set('missionId', filters.missionId);
    if (filters.tool) params.set('tool', filters.tool);
    if (filters.search) params.set('q', filters.search);
    return params;
}
