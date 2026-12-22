import {
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    ServiceUnavailableException,
} from '@nestjs/common';
import { AgentRepository, AgentRunRepository } from '@ever-works/agent/database';
import type { PublicStatsCountsDto, PublicStatsResponseDto } from './dto/public-stats.dto';
import { PUBLIC_STATS_CONFIG, type PublicStatsRuntimeConfig } from './public-stats.tokens';
import { RefreshingSnapshot } from './refreshing-snapshot';

/** The one path this module serves. */
export const PUBLIC_STATS_PATH = '/api/public/stats';

/** How long the running counts (`agentsRunning`, `runsRunning`) are served from memory. */
export const PUBLIC_STATS_RUNNING_TTL_MS = 2_000;
/** How long the totals (`agents`, `runsStarted`, `runsFinished`) are served from memory. */
export const PUBLIC_STATS_TOTALS_TTL_MS = 60_000;
/** After a failed read, how long before the database is asked again. */
export const PUBLIC_STATS_RETRY_MS = 2_000;

/** The running counts, with the instant they were read. */
interface RunningSnapshot {
    computedAt: Date;
    all: { agents: number; runs: number };
    own: { agents: number; runs: number } | null;
}

/** The totals: Agents that exist, runs ever started, runs finished. */
interface TotalsSnapshot {
    all: { agents: number; started: number; finished: number };
    own: { agents: number; started: number; finished: number } | null;
}

/**
 * The numbers behind `GET /api/public/stats`: how many Agents exist and are
 * running, and how many runs are running, have started and have finished —
 * for the whole installation (`all`) and, when the operator lists their own
 * Organizations, for those only (`own`).
 *
 * Counts only. Every figure is an aggregate over a whole table; nothing here
 * reads a row, an id, a name or any text, and no per-Organization figure is
 * ever built — `own` is one sum over the configured list.
 *
 * Cheap and bounded, whatever the request rate: the running counts are read
 * at most once every {@link PUBLIC_STATS_RUNNING_TTL_MS} and the totals once
 * every {@link PUBLIC_STATS_TOTALS_TTL_MS}, in this process; concurrent
 * requests share one read; and when a read fails the last good numbers are
 * served (with the `computedAt` they were read at) — 503 only when there are
 * none yet. Each API replica keeps its own copy, so two replicas can differ
 * by up to those intervals.
 */
@Injectable()
export class PublicStatsService {
    private readonly logger = new Logger(PublicStatsService.name);
    private readonly running: RefreshingSnapshot<RunningSnapshot>;
    private readonly totals: RefreshingSnapshot<TotalsSnapshot>;

    constructor(
        @Inject(PUBLIC_STATS_CONFIG) private readonly config: PublicStatsRuntimeConfig,
        private readonly runs: AgentRunRepository,
        private readonly agents: AgentRepository,
    ) {
        for (const warning of config.warnings) {
            this.logger.warn(`Public statistics configuration: ${warning}`);
        }
        this.running = new RefreshingSnapshot<RunningSnapshot>({
            ttlMs: PUBLIC_STATS_RUNNING_TTL_MS,
            retryMs: PUBLIC_STATS_RETRY_MS,
            load: () => this.loadRunning(),
            onLoadError: (error, servingLastGood) =>
                this.reportFailure('running counts', error, servingLastGood),
        });
        this.totals = new RefreshingSnapshot<TotalsSnapshot>({
            ttlMs: PUBLIC_STATS_TOTALS_TTL_MS,
            retryMs: PUBLIC_STATS_RETRY_MS,
            load: () => this.loadTotals(),
            onLoadError: (error, servingLastGood) =>
                this.reportFailure('totals', error, servingLastGood),
        });
    }

    /**
     * @throws NotFoundException when the route is switched off — the same
     * answer an absent route gives, and the database is not touched.
     * @throws ServiceUnavailableException when the counts cannot be read and
     * none were read before.
     */
    async getStats(): Promise<PublicStatsResponseDto> {
        if (!this.config.enabled) {
            throw new NotFoundException(`Cannot GET ${PUBLIC_STATS_PATH}`);
        }

        let running: RunningSnapshot;
        let totals: TotalsSnapshot;
        try {
            [running, totals] = await Promise.all([this.running.get(), this.totals.get()]);
        } catch {
            // Logged where it failed (`reportFailure`); the caller gets no detail.
            throw new ServiceUnavailableException('Statistics are temporarily unavailable');
        }

        const body: PublicStatsResponseDto = {
            computedAt: running.computedAt.toISOString(),
            all: counts(running.all, totals.all),
        };
        if (this.config.ownOrganizationIds.length > 0 && running.own && totals.own) {
            body.own = counts(running.own, totals.own);
        }
        return body;
    }

    private async loadRunning(): Promise<RunningSnapshot> {
        // The instant the read starts: the counts are a snapshot of that moment.
        const computedAt = new Date();
        const { all, own } = await this.runs.countRunningForPublicStats(
            this.config.ownOrganizationIds,
        );
        return { computedAt, all, own };
    }

    private async loadTotals(): Promise<TotalsSnapshot> {
        const [agents, runs] = await Promise.all([
            this.agents.countExistingForPublicStats(this.config.ownOrganizationIds),
            this.runs.countStartedForPublicStats(this.config.ownOrganizationIds),
        ]);
        return {
            all: { agents: agents.all, ...runs.all },
            own: agents.own !== null && runs.own ? { agents: agents.own, ...runs.own } : null,
        };
    }

    private reportFailure(what: string, error: unknown, servingLastGood: boolean): void {
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(
            `Public statistics: reading the ${what} failed (${reason}); ` +
                (servingLastGood ? 'serving the last good values.' : 'no earlier values to serve.'),
        );
    }
}

/** Exactly the five public counts, each a non-negative integer. */
function counts(
    running: { agents: number; runs: number },
    totals: { agents: number; started: number; finished: number },
): PublicStatsCountsDto {
    return {
        agents: toCount(totals.agents),
        agentsRunning: toCount(running.agents),
        runsRunning: toCount(running.runs),
        runsStarted: toCount(totals.started),
        runsFinished: toCount(totals.finished),
    };
}

function toCount(value: unknown): number {
    const n = typeof value === 'number' ? value : Number(value ?? 0);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(Math.trunc(n), Number.MAX_SAFE_INTEGER);
}
