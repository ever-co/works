import type { RunLedgerFilters } from '@ever-works/contracts';
import {
    buildCostsQuery,
    type CostsBreakdown,
    type CostsBreakdownRow,
    type CostsByMeter,
    type CostsWindowDays,
} from '@/lib/api/costs.shared';
import { buildRunsSearch } from '@/components/runs/runs.shared';
import { ROUTES } from '@/lib/constants';

/** Mirrors `BREAKDOWN_EVERYTHING_ELSE_KEY` of the API: the row that folds every kind after the top ones. */
export const EVERYTHING_ELSE_KEY = 'everything-else';

/** Everything the Breakdown tab renders for one window. A part that could not be read is null. */
export interface BreakdownSnapshot {
    byTool: CostsBreakdown | null;
    byMission: CostsBreakdown | null;
    byMeter: CostsByMeter | null;
}

export type BreakdownSection = 'by-tool' | 'by-mission' | 'by-meter';

export interface BreakdownQuery {
    windowDays: CostsWindowDays;
    /** Every row instead of the top ones and "Everything else". */
    full?: boolean;
}

/** The kinds of call with a name of their own; the API's key is `capability.operation`. */
export const TOOL_NAMES = {
    'search.query': 'search',
    'extractor.page': 'page',
    'screenshot.capture': 'screenshot',
    'ai.managed': 'ai',
    'metrics.read': 'metrics',
    'mcp.toolCall': 'connected',
    'email.send': 'email',
    'notification.send': 'notification',
} as const;
export type ToolKey = keyof typeof TOOL_NAMES;

export function isNamedTool(key: string): key is ToolKey {
    return Object.hasOwn(TOOL_NAMES, key);
}

export function breakdownUrl(section: BreakdownSection, query: BreakdownQuery): string {
    return `/api/usage/costs/${section}${buildCostsQuery(query)}`;
}

/** Shares are of the credits as soon as any were used; without credits they are of the cost. */
export function shareBase(breakdown: CostsBreakdown): 'shareOfCredits' | 'shareOfCost' {
    if (breakdown.totalCredits > 0) return 'shareOfCredits';
    return 'shareOfCost';
}

/** What the page says about credits is only true where runs are not charged by the price list. */
export function creditsAreListPrice(byMeter: CostsByMeter): boolean {
    const usedCredits = byMeter.meters.some((meter) => meter.credits > 0);
    return usedCredits && byMeter.settlementMode === 'provider_cost';
}

export function rowKey(row: CostsBreakdownRow): string {
    return row.key ?? '__none__';
}

export function missionRunsHref(missionId: string, windowDays: CostsWindowDays): string {
    return runsHref({ missionId }, windowDays);
}

export function toolRunsHref(tool: string, windowDays: CostsWindowDays): string {
    return runsHref({ tool }, windowDays);
}

/** The runs of the same days the breakdown was counted over. */
function runsHref(filters: RunLedgerFilters, windowDays: CostsWindowDays): string {
    const search = buildRunsSearch({
        granularity: 'day',
        date: null,
        windowDays,
        filters,
        runId: null,
    });
    return `${ROUTES.DASHBOARD_RUNS}?${search}`;
}
