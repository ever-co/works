import type {
    AgentScorecardMetric,
    AgentScorecardPeriod,
    AgentScorecardSource,
} from '../entities/agent.entity';
import {
    addCalendarDays,
    addCalendarMonths,
    calendarDateInTimezone,
    startOfCalendarDate,
    startOfCalendarMonth,
    startOfIsoWeek,
} from './run-window';
import { isCountedMetric } from './scorecard';

/** A half-open `[from, to)` range of instants. */
export interface ScorecardWindow {
    from: Date;
    to: Date;
}

/** Counts one source inside one window; an Agent with nothing to count is absent. */
export type ScorecardCountReader = (
    source: AgentScorecardSource,
    agentIds: string[],
    window: ScorecardWindow,
) => Promise<Map<string, number>>;

export interface ScorecardCountOptions {
    /** IANA timezone the week, month or quarter begins in. */
    timezone: string;
    now?: Date;
    onReadError?: (source: AgentScorecardSource, error: unknown) => void;
}

interface AgentWithScorecard {
    id: string;
    scorecard?: AgentScorecardMetric[] | null;
}

interface CountRequest {
    source: AgentScorecardSource;
    period: AgentScorecardPeriod;
    agentIds: Set<string>;
}

/** First day of the calendar quarter containing `date` (`YYYY-MM-DD`). */
function startOfCalendarQuarter(date: string): string {
    const month = Number(date.slice(5, 7));
    const monthsIntoQuarter = (month - 1) % 3;
    return addCalendarMonths(startOfCalendarMonth(date), -monthsIntoQuarter);
}

function periodDates(period: AgentScorecardPeriod, today: string): { start: string; end: string } {
    if (period === 'weekly') {
        const start = startOfIsoWeek(today);
        return { start, end: addCalendarDays(start, 7) };
    }
    if (period === 'monthly') {
        const start = startOfCalendarMonth(today);
        return { start, end: addCalendarMonths(start, 1) };
    }
    const start = startOfCalendarQuarter(today);
    return { start, end: addCalendarMonths(start, 3) };
}

/** The week (from Monday), month or quarter that contains `now` in `timezone`. */
export function resolveScorecardWindow(
    period: AgentScorecardPeriod,
    timezone: string,
    now: Date,
): ScorecardWindow {
    const today = calendarDateInTimezone(now, timezone);
    const { start, end } = periodDates(period, today);
    return {
        from: startOfCalendarDate(start, timezone),
        to: startOfCalendarDate(end, timezone),
    };
}

/** Is there anything to count? False = the scorecards can be answered as stored. */
export function hasCountedMetrics(agents: readonly AgentWithScorecard[]): boolean {
    return agents.some((agent) => agent.scorecard?.some(isCountedMetric) ?? false);
}

function requestKey(source: AgentScorecardSource, period: AgentScorecardPeriod): string {
    return `${source}|${period}`;
}

function collectRequests(agents: readonly AgentWithScorecard[]): Map<string, CountRequest> {
    const requests = new Map<string, CountRequest>();
    for (const agent of agents) {
        for (const metric of agent.scorecard ?? []) {
            if (!isCountedMetric(metric)) continue;
            const key = requestKey(metric.countedFrom, metric.period);
            const request = requests.get(key) ?? {
                source: metric.countedFrom,
                period: metric.period,
                agentIds: new Set<string>(),
            };
            request.agentIds.add(agent.id);
            requests.set(key, request);
        }
    }
    return requests;
}

/**
 * The same Agents with the number of every counted metric filled in. One read
 * per source and period, however many Agents and metrics use it. A read that
 * fails leaves `current: null` ("not available"), never 0. Agents without a
 * counted metric come back as they are.
 */
export async function withScorecardCounts<T extends AgentWithScorecard>(
    agents: T[],
    read: ScorecardCountReader,
    options: ScorecardCountOptions,
): Promise<T[]> {
    const requests = collectRequests(agents);
    if (requests.size === 0) return agents;

    const now = options.now ?? new Date();
    const counts = new Map<string, Map<string, number>>();
    const readings = [...requests].map(async ([key, { source, period, agentIds }]) => {
        try {
            const window = resolveScorecardWindow(period, options.timezone, now);
            counts.set(key, await read(source, [...agentIds], window));
        } catch (error) {
            options.onReadError?.(source, error);
        }
    });
    await Promise.all(readings);

    const countOf = (agentId: string, metric: AgentScorecardMetric): AgentScorecardMetric => {
        if (!isCountedMetric(metric)) return metric;
        const byAgent = counts.get(requestKey(metric.countedFrom, metric.period));
        if (!byAgent) return { ...metric, current: null };
        return { ...metric, current: byAgent.get(agentId) ?? 0 };
    };
    return agents.map((agent) => {
        if (!agent.scorecard?.some(isCountedMetric)) return agent;
        return { ...agent, scorecard: agent.scorecard.map((metric) => countOf(agent.id, metric)) };
    });
}
