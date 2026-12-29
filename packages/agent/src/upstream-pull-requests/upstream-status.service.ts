import { Injectable, Logger, Optional } from '@nestjs/common';
import { UPSTREAM_POLLING, type UpstreamChecksSummary } from '@ever-works/contracts';
import type { GitPullRequestStatus } from '@ever-works/plugin';
import { DistributedTaskLockService } from '../cache/distributed-task-lock.service';
import { config } from '../config';
import {
    UpstreamPullRequestRepository,
    type UpstreamPullRequestPatch,
} from '../database/repositories/upstream-pull-request.repository';
import { ActivityStatus } from '../entities/activity-log.types';
import type { UpstreamPullRequest } from '../entities/upstream-pull-request.entity';
import { GitFacadeService } from '../facades/git.facade';
import {
    isUpstreamCredentialPause,
    UpstreamCredentialService,
} from './upstream-credential.service';
import { UPSTREAM_PR_TELEMETRY_EVENTS, UpstreamPrTelemetry } from './upstream-pr.telemetry';
import { UpstreamPullRequestRecordService } from './upstream-pull-request-record.service';

/**
 * APW-09 T18, first half — what became of the pull requests already open on the original
 * project (FR-28…FR-30, FR-32). Reviews, contributor agreements, expired approvals and deleting
 * fork branches are the second half and not here.
 *
 * Reads use the App Work's credential of record (FR-43), never the author's or the platform's.
 * A record whose credential is paused, or whose read failed, keeps its state and is looked at
 * again later. Nothing on the original project is ever changed.
 */

export const UPSTREAM_STATUS_LOCK_KEY = 'upstream-pull-requests:status' as const;
export const UPSTREAM_STATUS_LOCK_TTL_MS = 90_000;
/** Under the ten minutes between two ticks, so a hung pass cannot hold the next one back. */
export const UPSTREAM_STATUS_LOCK_MAX_LIFETIME_MS = 9 * 60_000;

/** Records read at the same time; one provider read is up to three requests. */
export const UPSTREAM_STATUS_CONCURRENCY = 5;

/** Kept on a record that was closed because its pull request can no longer be read (plan §9.2). */
export const UPSTREAM_UNREACHABLE_DETAIL = 'The upstream repository is no longer reachable.';

export type UpstreamStatusSkipReason = 'locked' | 'lockUnavailable' | 'paused' | 'unavailable';

export interface UpstreamStatusSummary {
    /** `null` when the pass ran, otherwise why it did not. */
    skipped: UpstreamStatusSkipReason | null;
    scanned: number;
    merged: number;
    closed: number;
    stillOpen: number;
    /** The credential of record cannot be used at the moment; no provider call was made. */
    waitingForCredential: number;
    failed: number;
}

type UpstreamStatusOutcome =
    'merged' | 'closed' | 'stillOpen' | 'waitingForCredential' | 'failed' | 'movedMeanwhile';

@Injectable()
export class UpstreamStatusService {
    private readonly logger = new Logger(UpstreamStatusService.name);

    constructor(
        @Optional() private readonly records?: UpstreamPullRequestRepository,
        @Optional() private readonly writer?: UpstreamPullRequestRecordService,
        @Optional() private readonly credentials?: UpstreamCredentialService,
        @Optional() private readonly git?: GitFacadeService,
        @Optional() private readonly locks?: DistributedTaskLockService,
        @Optional() private readonly telemetry?: UpstreamPrTelemetry,
    ) {}

    /** One tick, under one lock. `nowMs` is a clock for the specs only. */
    async runSweep(nowMs?: number): Promise<UpstreamStatusSummary> {
        const wired = this.records && this.writer && this.credentials && this.git;
        if (!wired) return emptySummary('unavailable');
        if (!config.everWorks.apps.upstreamPullRequestsEnabled()) return emptySummary('paused');
        if (!this.locks) {
            this.logger.warn('Upstream pull request status: no lock service, nothing was read.');
            return emptySummary('lockUnavailable');
        }

        const lock = await this.locks.runExclusive(
            UPSTREAM_STATUS_LOCK_KEY,
            () => this.sweep(new Date(nowMs ?? Date.now())),
            {
                ttlMs: UPSTREAM_STATUS_LOCK_TTL_MS,
                maxLifetimeMs: UPSTREAM_STATUS_LOCK_MAX_LIFETIME_MS,
            },
        );
        if (!lock.acquired || !lock.result) return emptySummary('locked');
        return lock.result;
    }

    private async sweep(now: Date): Promise<UpstreamStatusSummary> {
        const due = await this.records.findDueOpen(now, UPSTREAM_POLLING.batch);
        const summary = emptySummary(null);
        summary.scanned = due.length;

        for (let start = 0; start < due.length; start += UPSTREAM_STATUS_CONCURRENCY) {
            const group = due.slice(start, start + UPSTREAM_STATUS_CONCURRENCY);
            const outcomes = await Promise.all(group.map((row) => this.checkSafely(row, now)));
            for (const outcome of outcomes) {
                if (outcome !== 'movedMeanwhile') summary[outcome] += 1;
            }
        }

        const reads = summary.merged + summary.closed + summary.stillOpen;
        this.telemetry?.track(UPSTREAM_PR_TELEMETRY_EVENTS.statusSweep, {
            scanned: summary.scanned,
            changed: summary.merged + summary.closed,
            failed: summary.failed,
            providerRequests: reads + summary.failed,
        });
        return summary;
    }

    /** One bad record never stops the others. */
    private async checkSafely(row: UpstreamPullRequest, now: Date): Promise<UpstreamStatusOutcome> {
        try {
            return await this.check(row, now);
        } catch (error) {
            this.logger.warn(
                `Upstream pull request ${row.id}: the status read failed (${errorText(error)}). It keeps its state.`,
            );
            await this.lookAgainLater(row, now).catch((later: unknown) =>
                this.logger.warn(
                    `Upstream pull request ${row.id}: moving the next look failed (${errorText(later)}).`,
                ),
            );
            return 'failed';
        }
    }

    private async check(row: UpstreamPullRequest, now: Date): Promise<UpstreamStatusOutcome> {
        if (typeof row.number !== 'number' || isDeniedUpstream(row)) {
            const waiting = await this.lookAgainLater(row, now);
            return waiting ? 'stillOpen' : 'movedMeanwhile';
        }

        const resolution = await this.credentials.resolveForBackgroundJob(row.workId);
        if (isUpstreamCredentialPause(resolution)) {
            await this.lookAgainLater(row, now);
            return 'waitingForCredential';
        }

        const status = await this.git.getPullRequestStatus(
            row.upstreamOwner,
            row.upstreamRepo,
            row.number,
            {
                token: resolution.credential.token,
                providerId: resolution.credential.providerId,
                userId: resolution.credential.userId,
                workId: row.workId,
            },
        );
        if (!status) return this.markClosed(row, null, now);
        if (status.merged || status.state === 'merged') return this.markMerged(row, status, now);
        if (status.state === 'closed') return this.markClosed(row, status, now);
        return this.markStillOpen(row, status, now);
    }

    private async markMerged(
        row: UpstreamPullRequest,
        status: GitPullRequestStatus,
        now: Date,
    ): Promise<UpstreamStatusOutcome> {
        const moved = await this.writer.transition(
            row,
            ['open'],
            'merged',
            { ...finalPatch(row, status, now), mergedAt: now },
            {
                event: 'app.upstream_pr.merged',
                status: ActivityStatus.COMPLETED,
                summary: `The pull request on ${nameOf(row)} was merged`,
            },
        );
        if (!moved) return 'movedMeanwhile';
        this.trackFinal(row, 'merged', now);
        return 'merged';
    }

    /** `status` is `null` when the provider no longer knows the pull request. */
    private async markClosed(
        row: UpstreamPullRequest,
        status: GitPullRequestStatus | null,
        now: Date,
    ): Promise<UpstreamStatusOutcome> {
        const patch: UpstreamPullRequestPatch = { ...finalPatch(row, status, now), closedAt: now };
        let summary = `The pull request on ${nameOf(row)} was closed without being merged`;
        if (!status) {
            patch.refusalDetail = UPSTREAM_UNREACHABLE_DETAIL;
            summary = `The pull request on ${nameOf(row)} is no longer reachable`;
        }
        const moved = await this.writer.transition(row, ['open'], 'closed', patch, {
            event: 'app.upstream_pr.closed',
            status: ActivityStatus.COMPLETED,
            summary,
        });
        if (!moved) return 'movedMeanwhile';
        this.trackFinal(row, 'closed', now);
        return 'closed';
    }

    private async markStillOpen(
        row: UpstreamPullRequest,
        status: GitPullRequestStatus,
        now: Date,
    ): Promise<UpstreamStatusOutcome> {
        const checksSummary = summarizeUpstreamChecks(status);
        const headSha = status.headSha ?? row.headSha ?? null;
        const draft = status.state === 'draft';
        const active = sawActivity(row, { checksSummary, headSha, draft });
        const lastActivity = active ? now : lastActivityOf(row, now);
        const moved = await this.records.patchIf(row.id, row.workId, ['open'], {
            checksSummary,
            headSha,
            draft,
            lastUpstreamActivityAt: lastActivity,
            lastCheckedAt: now,
            nextCheckAt: nextUpstreamCheckAt(lastActivity, now),
        });
        return moved ? 'stillOpen' : 'movedMeanwhile';
    }

    /**
     * No answer this time. Unlike a real read, this never ends the tracking: after 90 days without
     * an answer the record would otherwise stay open for ever once the connection works again.
     */
    private async lookAgainLater(row: UpstreamPullRequest, now: Date): Promise<boolean> {
        const planned = nextUpstreamCheckAt(lastActivityOf(row, now), now);
        const latest = new Date(now.getTime() + UPSTREAM_POLLING.lateIntervalMs);
        return this.records.patchIf(row.id, row.workId, ['open'], {
            nextCheckAt: planned ?? latest,
        });
    }

    private trackFinal(row: UpstreamPullRequest, outcome: 'merged' | 'closed', now: Date): void {
        const openedAt = toDate(row.openedAt) ?? now;
        const daysOpen = Math.max(0, Math.floor((now.getTime() - openedAt.getTime()) / DAY_MS));
        this.telemetry?.track(
            UPSTREAM_PR_TELEMETRY_EVENTS.final,
            { outcome, daysOpen },
            row.userId,
        );
    }
}

const DAY_MS = 86_400_000;

/**
 * The checks of one pull request in one word (plan §2.4).
 *
 * `checks` is a sample of at most twenty, `ciState` is the verdict over all of them. The roll-up
 * counts "a maintainer must approve this run" as failing, which is wrong for an outside
 * contributor, so that one conclusion is read from the sample (FR-30).
 */
export function summarizeUpstreamChecks(
    status: Pick<GitPullRequestStatus, 'ciState' | 'checks' | 'checksComplete'>,
): UpstreamChecksSummary {
    const conclusions = (status.checks ?? []).map((check) => check.conclusion);
    const failed = conclusions.includes('failure') || conclusions.includes('timed_out');
    if (failed) return 'failing';
    if (conclusions.includes('action_required')) return 'waiting_for_maintainers';
    if (status.ciState === 'passing' && status.checksComplete === false) return 'pending';
    return status.ciState;
}

/**
 * When to look again: every 30 minutes in the first week after the last activity, every 6 hours
 * after that, and `null` (tracking stops) once nothing happened for 90 days (FR-29).
 */
export function nextUpstreamCheckAt(lastActivity: Date, now: Date): Date | null {
    const quietMs = now.getTime() - lastActivity.getTime();
    if (quietMs > UPSTREAM_POLLING.pauseAfterInactivityMs) return null;
    const isEarly = quietMs <= UPSTREAM_POLLING.earlyWindowMs;
    const intervalMs = isEarly ? UPSTREAM_POLLING.earlyIntervalMs : UPSTREAM_POLLING.lateIntervalMs;
    return new Date(now.getTime() + intervalMs);
}

/** The first read only fills in what was never read before; that is no activity. */
function sawActivity(
    row: UpstreamPullRequest,
    seen: { checksSummary: UpstreamChecksSummary; headSha: string | null; draft: boolean },
): boolean {
    if (!row.lastCheckedAt) return false;
    const checksChanged = (row.checksSummary ?? null) !== seen.checksSummary;
    const commitChanged = (row.headSha ?? null) !== seen.headSha;
    const draftChanged = (row.draft === true) !== seen.draft;
    return checksChanged || commitChanged || draftChanged;
}

function finalPatch(
    row: UpstreamPullRequest,
    status: GitPullRequestStatus | null,
    now: Date,
): UpstreamPullRequestPatch {
    const patch: UpstreamPullRequestPatch = {
        nextCheckAt: null,
        lastCheckedAt: now,
        lastUpstreamActivityAt: now,
    };
    if (status) {
        patch.checksSummary = summarizeUpstreamChecks(status);
        patch.headSha = status.headSha ?? row.headSha ?? null;
    }
    return patch;
}

function lastActivityOf(row: UpstreamPullRequest, now: Date): Date {
    return (
        toDate(row.lastUpstreamActivityAt) ?? toDate(row.openedAt) ?? toDate(row.createdAt) ?? now
    );
}

function toDate(value: Date | string | null | undefined): Date | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
}

/** FR-41: the platform makes no call at all to a project on the operator's deny list. */
function isDeniedUpstream(row: UpstreamPullRequest): boolean {
    const fullName = `${row.upstreamOwner}/${row.upstreamRepo}`.toLowerCase();
    return config.everWorks.apps.upstreamDenyList().includes(fullName);
}

function nameOf(row: UpstreamPullRequest): string {
    return `${row.upstreamOwner}/${row.upstreamRepo} (#${row.number})`;
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function emptySummary(skipped: UpstreamStatusSkipReason | null): UpstreamStatusSummary {
    return {
        skipped,
        scanned: 0,
        merged: 0,
        closed: 0,
        stillOpen: 0,
        waitingForCredential: 0,
        failed: 0,
    };
}
