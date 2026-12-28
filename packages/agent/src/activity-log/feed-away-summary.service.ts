import { Injectable, Logger } from '@nestjs/common';
import {
    FEED_AWAY_BUDGET_MS,
    FEED_AWAY_MIN_MS,
    FEED_AWAY_SCAN_MAX,
    FEED_AWAY_TOP_AGENTS,
    FEED_AWAY_WINDOW_DAYS,
    type FeedActorSummaryDto,
    type FeedAwaySummaryDto,
    type FeedAwaySummaryResponseDto,
    type FeedKind,
} from '@ever-works/contracts';
import type { OwnershipScope } from '../database/ownership-scope';
import {
    ActivityLogRepository,
    type ActivityFeedScanRow,
} from '../database/repositories/activity-log.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import { FeedReadStateRepository } from '../database/repositories/feed-read-state.repository';
import type { Agent } from '../entities/agent.entity';
import type { FeedReadState } from '../entities/feed-read-state.entity';
import { actorAgentIdOf } from './feed-actor';
import { resolveFeedKind } from './feed-kind';
import { sanitizeNarrationParam } from './feed-narration';
import { PERSON_ACTION_TYPES, encodeFeedWindow } from './feed.service';

const WINDOW_MS = FEED_AWAY_WINDOW_DAYS * 24 * 60 * 60 * 1000;

interface AgentTally {
    agentId: string;
    count: number;
    lastActivityAt: string;
    /** The name captured on the newest record, for an agent that is gone by now. */
    recordedName: string | null;
}

class FeedAwaySummaryTimeoutError extends Error {
    constructor() {
        super(`No away summary within ${FEED_AWAY_BUDGET_MS} ms.`);
        this.name = 'FeedAwaySummaryTimeoutError';
    }
}

/**
 * Live Feed — what happened while the person was away (spec FR-28 to FR-35).
 *
 * Counting only, over records the feed itself lists. A summary that fails or
 * takes too long says so; it never holds up or breaks the feed.
 */
@Injectable()
export class FeedAwaySummaryService {
    private readonly logger = new Logger(FeedAwaySummaryService.name);

    constructor(
        private readonly states: FeedReadStateRepository,
        private readonly activityLogs: ActivityLogRepository,
        private readonly agents: AgentRepository,
    ) {}

    async getSummary(
        userId: string,
        ownershipScope: OwnershipScope,
        now: Date = new Date(),
    ): Promise<FeedAwaySummaryResponseDto> {
        const state = await this.states.find(userId, ownershipScope);
        if (!state) return { state: 'none' };
        const awaySince = lastPresentAt(state);
        const awayForMs = now.getTime() - awaySince.getTime();
        if (awayForMs < FEED_AWAY_MIN_MS) return { state: 'none' };

        try {
            const summary = await withinBudget(
                this.summarize(userId, ownershipScope, state, awaySince, now),
            );
            return summary ? { state: 'ready', summary } : { state: 'none' };
        } catch (error) {
            this.logger.warn(`Away summary not available: ${describe(error)}`);
            return { state: 'failed', awayForMs };
        }
    }

    private async summarize(
        userId: string,
        ownershipScope: OwnershipScope,
        state: FeedReadState,
        awaySince: Date,
        now: Date,
    ): Promise<FeedAwaySummaryDto | null> {
        const awayForMs = now.getTime() - awaySince.getTime();
        const truncatedToWindow = awayForMs > WINDOW_MS;
        const windowStart = truncatedToWindow ? new Date(now.getTime() - WINDOW_MS) : awaySince;
        const { rows, hasMore, oldest, newest } = await this.activityLogs.scanFeedRows(
            {
                userId,
                newerThan: { createdAt: state.lastSeenKey, id: state.lastSeenActivityId },
                exceptPersonActionTypes: PERSON_ACTION_TYPES,
                since: windowStart,
                limit: FEED_AWAY_SCAN_MAX,
            },
            ownershipScope,
        );
        if (!oldest || !newest) return null;

        const byKind = countByKind(rows);
        const tallies = tallyAgents(rows);
        const topActors = await this.describeAgents(userId, tallies.slice(0, FEED_AWAY_TOP_AGENTS));
        return {
            awayForMs,
            windowStart: windowStart.toISOString(),
            windowEnd: now.toISOString(),
            truncatedToWindow,
            truncatedToScanCap: hasMore,
            total: rows.length,
            byKind,
            topActors,
            otherActorCount: tallies.length - topActors.length,
            decisionsWaiting: byKind.decision,
            failures: byKind.problem,
            window: encodeFeedWindow({ oldest, newest }),
        };
    }

    private async describeAgents(
        userId: string,
        tallies: AgentTally[],
    ): Promise<FeedActorSummaryDto[]> {
        if (tallies.length === 0) return [];
        const ids = tallies.map((tally) => tally.agentId);
        const known = await this.agents.findManyByIdsForUser(userId, ids);
        const byId = new Map(known.map((agent) => [agent.id, agent]));
        return tallies.map((tally) => describeAgent(tally, byId.get(tally.agentId)));
    }
}

/** Closing the summary is a sign of presence too, even when nothing was marked as seen. */
function lastPresentAt(state: FeedReadState): Date {
    const visitedAt = new Date(state.lastVisitedAt);
    if (!state.awaySummaryDismissedAt) return visitedAt;
    const dismissedAt = new Date(state.awaySummaryDismissedAt);
    return dismissedAt > visitedAt ? dismissedAt : visitedAt;
}

function countByKind(rows: readonly ActivityFeedScanRow[]): Record<FeedKind, number> {
    const counts: Record<FeedKind, number> = {
        work: 0,
        decision: 0,
        delivery: 0,
        problem: 0,
        system: 0,
    };
    for (const row of rows) {
        const kind = resolveFeedKind(row.actionType, row.status);
        counts[kind] += 1;
    }
    return counts;
}

/** Busiest agent first. `rows` are newest first, so an agent's first row is its newest. */
function tallyAgents(rows: readonly ActivityFeedScanRow[]): AgentTally[] {
    const tallies = new Map<string, AgentTally>();
    for (const row of rows) {
        const agentId = actorAgentIdOf(row);
        if (!agentId) continue;
        const tally = tallies.get(agentId);
        if (tally) {
            tally.count += 1;
            continue;
        }
        tallies.set(agentId, {
            agentId,
            count: 1,
            lastActivityAt: new Date(row.createdAt).toISOString(),
            recordedName: row.actorLabel ?? null,
        });
    }
    return [...tallies.values()].sort((a, b) => b.count - a.count);
}

function describeAgent(tally: AgentTally, agent: Agent | undefined): FeedActorSummaryDto {
    return {
        agentId: tally.agentId,
        label: agent?.name ?? sanitizeNarrationParam(tally.recordedName),
        status: agent?.status ?? 'deleted',
        avatarMode: agent?.avatarMode ?? null,
        count: tally.count,
        lastActivityAt: tally.lastActivityAt,
    };
}

async function withinBudget<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new FeedAwaySummaryTimeoutError()), FEED_AWAY_BUDGET_MS);
    });
    try {
        return await Promise.race([work, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

function describe(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
