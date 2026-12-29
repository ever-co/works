import {
    BadRequestException,
    ConflictException,
    Injectable,
    Logger,
    NotFoundException,
    ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { ActivityLog } from '../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import {
    ALREADY_UNDONE,
    SCHEDULE_CONFIRMATION_REQUIRED,
    SCHEDULE_NOTHING_TO_PAUSE,
    SCHEDULE_SCOPE_TOO_LARGE,
    SCHEDULE_SOURCES_UNAVAILABLE,
    UNDO_WINDOW_CLOSED,
} from './schedule-control.codes';
import {
    parseScheduleId,
    ScheduleControlService,
    type ScheduleControlContext,
} from './schedule-control.service';
import {
    SCHEDULE_BULK_PAUSE_LIMIT,
    SCHEDULE_PAUSE_ALL_WORD,
    SCHEDULE_UNDO_WINDOW_MS,
    type ScheduleBreakerScope,
    type ScheduleBulkPause,
    type ScheduleBulkPauseResult,
    type ScheduleBulkUndoResult,
    type SchedulePausePreview,
    type ScheduleUndoSkipReason,
} from './schedule-breaker.types';
import type { SchedulePageFilters, ScheduleSourceType, ScheduleView } from './schedule-view.types';
import { SchedulesService } from './schedules.service';

/** The `action` of the entry that holds one batch, before and after its undo. */
export const SCHEDULES_PAUSED_TOGETHER = 'schedules.paused_together';
export const SCHEDULES_PAUSED_TOGETHER_UNDONE = 'schedules.paused_together.undone';
export const SCHEDULES_RESUMED_TOGETHER = 'schedules.resumed_together';

const DAY_MS = 24 * 60 * 60_000;

/** Schedules written at the same time, so 500 of them take seconds and not a minute. */
const WRITES_AT_ONCE = 10;

/** How far back a run may have started and still count as going on. */
const IN_FLIGHT_WINDOW_MS = 31 * DAY_MS;

/**
 * Entries are read a day back and then compared by the time in `details`: the database fills
 * `createdAt` in its own time zone, which can lie hours from the server's.
 */
const ENTRY_LOOKBACK_MS = DAY_MS;
const ENTRY_LOOKBACK_LIMIT = 20;

/** What the entry of one batch keeps. */
interface BatchDetails {
    scope: ScheduleBreakerScope['scope'];
    /** Not `agentId`: Activity would show the Agent as the one who paused. */
    forAgentId: string | null;
    forAgentName: string | null;
    pausedCount: number;
    pausedAt: string;
    /**
     * Schedule id to a mark of how the pause left it. An empty mark means that the entry was
     * written and the pause did not finish, so only "is it paused" can be compared.
     */
    paused: Record<string, string>;
}

interface UndoPlan {
    rows: ScheduleView[];
    skipped: Partial<Record<ScheduleUndoSkipReason, number>>;
}

/**
 * Pause everything (AW-10 FR-50 to FR-58): stops every schedule of the workspace, or of one Agent,
 * and starts exactly those again when the person undoes it in time.
 *
 * It deletes nothing and has no rule of its own about who may pause what: a schedule is taken only
 * when its row offers Pause to this person, and the write goes through `ScheduleControlService`.
 *
 * The exact list lives in the entry of Activity. The entry is written before the first pause, so
 * there is never a paused batch without a way back.
 */
@Injectable()
export class ScheduleBreakerService {
    private readonly logger = new Logger(ScheduleBreakerService.name);

    constructor(
        private readonly schedules: SchedulesService,
        private readonly controls: ScheduleControlService,
        private readonly runs: AgentRunRepository,
        private readonly activityLog: ActivityLogService,
    ) {}

    async preview(
        ctx: ScheduleControlContext,
        scope: ScheduleBreakerScope,
        now: Date = new Date(),
    ): Promise<SchedulePausePreview> {
        const [read, inFlightRunCount] = await Promise.all([
            this.readScope(ctx, scope, now),
            this.countRunsInFlight(ctx, scope, now),
        ]);
        const targets = read.rows.filter(canBePaused);
        return {
            scope: scope.scope,
            agentId: scope.agentId ?? null,
            agentName: agentNameOf(read.rows, scope),
            count: targets.length,
            includesHeartbeat: targets.some(isHeartbeat),
            missionCount: targets.filter(isMission).length,
            leftOutCount: read.rows.filter(isLeftOut).length,
            inFlightRunCount,
            limit: SCHEDULE_BULK_PAUSE_LIMIT,
            tooMany: targets.length > SCHEDULE_BULK_PAUSE_LIMIT,
            degraded: read.degraded,
        };
    }

    async pauseAll(
        ctx: ScheduleControlContext,
        scope: ScheduleBreakerScope,
        opts: { confirm?: string; now?: Date } = {},
    ): Promise<ScheduleBulkPauseResult> {
        assertConfirmed(scope, opts.confirm);
        const now = opts.now ?? new Date();
        const read = await this.readScope(ctx, scope, now);
        const targets = read.rows.filter(canBePaused);
        assertPausable(targets.length);

        const details: BatchDetails = {
            scope: scope.scope,
            forAgentId: scope.agentId ?? null,
            forAgentName: agentNameOf(read.rows, scope),
            pausedCount: targets.length,
            pausedAt: now.toISOString(),
            paused: Object.fromEntries(targets.map((row) => [row.id, ''])),
        };
        const entry = await this.writeEntry(ctx, details);

        const pausedIds = await this.pauseRows(ctx, targets);
        details.paused = await this.marksOf(ctx, scope, pausedIds, now);
        details.pausedCount = pausedIds.length;
        await this.finishEntry(entry, details);

        return {
            ...toBulkPause(entry.id, details, now),
            includedHeartbeat: targets.some(isHeartbeat),
            inFlightRunCount: await this.countRunsInFlight(ctx, scope, now),
            skipped: read.rows.filter(isLeftOut).length + targets.length - pausedIds.length,
            degraded: read.degraded,
        };
    }

    /** The newest pause of this workspace that this person can still undo, or null. */
    async latest(
        ctx: ScheduleControlContext,
        now: Date = new Date(),
    ): Promise<ScheduleBulkPause | null> {
        const entries = await this.activityLog.findRecentByAction({
            userId: ctx.userId,
            action: SCHEDULES_PAUSED_TOGETHER,
            since: new Date(now.getTime() - ENTRY_LOOKBACK_MS),
            limit: ENTRY_LOOKBACK_LIMIT,
        });
        for (const entry of entries) {
            const details = batchDetailsOf(entry);
            if (!details || !isOfWorkspace(entry, ctx)) continue;
            if (details.pausedCount === 0 || isTooLate(details, now)) continue;
            return toBulkPause(entry.id, details, now);
        }
        return null;
    }

    async undo(
        ctx: ScheduleControlContext,
        bulkActionId: string,
        now: Date = new Date(),
    ): Promise<ScheduleBulkUndoResult> {
        const { entry, details } = await this.requireBatch(ctx, bulkActionId);
        if (entry.action === SCHEDULES_PAUSED_TOGETHER_UNDONE) throw alreadyUndone();
        if (isTooLate(details, now)) {
            throw new ConflictException({
                code: UNDO_WINDOW_CLOSED,
                message: 'The time to undo this pause is over. Resume the schedules one by one.',
            });
        }
        const plan = await this.planUndo(ctx, details, now);
        await this.claimUndo(ctx, entry.id);

        const restored = await this.resumeRows(ctx, plan.rows);
        const failed = plan.rows.length - restored;
        const skippedReasons = { ...plan.skipped };
        if (failed > 0) skippedReasons.failed = failed;
        const skipped = Object.values(skippedReasons).reduce((sum, count) => sum + count, 0);
        await this.logUndo(ctx, entry.id, details, { restored, skipped, skippedReasons });
        return { bulkActionId: entry.id, restored, skipped, skippedReasons };
    }

    // ── internals ─────────────────────────────────────────────────

    private async readScope(
        ctx: ScheduleControlContext,
        scope: ScheduleBreakerScope,
        now: Date,
    ): Promise<{ rows: ScheduleView[]; degraded: ScheduleSourceType[] }> {
        if (scope.scope === 'agent' && !scope.agentId) {
            throw new BadRequestException('Name the agent whose schedules to pause.');
        }
        const { schedules, degraded } = await this.schedules.getTimedSchedules(
            { userId: ctx.userId, organizationId: ctx.organizationId },
            filtersOf(scope),
            now,
        );
        return { rows: schedules.map((schedule) => schedule.view), degraded };
    }

    private countRunsInFlight(
        ctx: ScheduleControlContext,
        scope: ScheduleBreakerScope,
        now: Date,
    ): Promise<number> {
        const window = {
            from: new Date(now.getTime() - IN_FLIGHT_WINDOW_MS),
            to: new Date(now.getTime() + DAY_MS),
        };
        return this.runs.countLedger(
            ctx.userId,
            window,
            { statuses: ['queued', 'running'], agentIds: agentIdsOf(scope) },
            { tenantId: ctx.tenantId, organizationId: ctx.organizationId },
        );
    }

    private writeEntry(ctx: ScheduleControlContext, details: BatchDetails): Promise<ActivityLog> {
        return this.activityLog.log({
            userId: ctx.userId,
            tenantId: ctx.tenantId,
            organizationId: ctx.organizationId,
            actorKind: 'user',
            action: SCHEDULES_PAUSED_TOGETHER,
            actionType: ActivityActionType.SCHEDULE_PAUSED,
            status: ActivityStatus.COMPLETED,
            summary: pausedSummary(details),
            details: { ...details },
        });
    }

    private async finishEntry(entry: ActivityLog, details: BatchDetails): Promise<void> {
        try {
            await this.activityLog.updateEntry(entry.id, {
                summary: pausedSummary(details),
                details: { ...details },
            });
        } catch (error) {
            // The entry written first still names every schedule, so Undo keeps working.
            this.logger.warn(`Could not complete the entry of a pause: ${String(error)}`);
        }
    }

    private async pauseRows(ctx: ScheduleControlContext, rows: ScheduleView[]): Promise<string[]> {
        return this.writeEach(rows, 'pause', (row) => this.controls.pauseRow(ctx, row));
    }

    private async resumeRows(ctx: ScheduleControlContext, rows: ScheduleView[]): Promise<number> {
        const resumed = await this.writeEach(rows, 'resume', (row) =>
            this.controls.resumeRow(ctx, row),
        );
        return resumed.length;
    }

    /** The ids that were written. One that fails never stops the others. */
    private async writeEach(
        rows: ScheduleView[],
        what: string,
        write: (row: ScheduleView) => Promise<void>,
    ): Promise<string[]> {
        const written: string[] = [];
        for (let start = 0; start < rows.length; start += WRITES_AT_ONCE) {
            const batch = rows.slice(start, start + WRITES_AT_ONCE);
            const results = await Promise.allSettled(batch.map((row) => write(row)));
            results.forEach((result, index) => {
                const { id } = batch[index];
                if (result.status === 'fulfilled') written.push(id);
                else this.logger.warn(`Could not ${what} ${id}: ${String(result.reason)}`);
            });
        }
        return written;
    }

    /** How the pause left each schedule, to see later whether somebody changed it. */
    private async marksOf(
        ctx: ScheduleControlContext,
        scope: ScheduleBreakerScope,
        ids: string[],
        now: Date,
    ): Promise<Record<string, string>> {
        const marks = Object.fromEntries(ids.map((id) => [id, '']));
        try {
            const { rows } = await this.readScope(ctx, scope, now);
            for (const row of rows) {
                if (row.id in marks) marks[row.id] = markOf(row);
            }
        } catch (error) {
            this.logger.warn(`Could not read the paused schedules again: ${String(error)}`);
        }
        return marks;
    }

    private async requireBatch(
        ctx: ScheduleControlContext,
        id: string,
    ): Promise<{ entry: ActivityLog; details: BatchDetails }> {
        const entry = await this.activityLog.findByIdAndUserId(id, ctx.userId);
        const details = batchDetailsOf(entry);
        if (!details || !isOfWorkspace(entry, ctx)) {
            throw new NotFoundException('This pause was not found.');
        }
        return { entry, details };
    }

    private async planUndo(
        ctx: ScheduleControlContext,
        details: BatchDetails,
        now: Date,
    ): Promise<UndoPlan> {
        const read = await this.readScope(ctx, { scope: 'workspace' }, now);
        const ids = Object.keys(details.paused);
        const unreadable = ids.some((id) =>
            read.degraded.includes(parseScheduleId(id)?.sourceType),
        );
        if (unreadable) {
            throw new ServiceUnavailableException({
                code: SCHEDULE_SOURCES_UNAVAILABLE,
                message: 'Some schedules cannot be read just now. Try again in a moment.',
            });
        }
        const byId = new Map(read.rows.map((row) => [row.id, row]));
        const plan: UndoPlan = { rows: [], skipped: {} };
        for (const id of ids) {
            const row = byId.get(id);
            const reason = reasonToLeaveAlone(row, details.paused[id]);
            if (reason) plan.skipped[reason] = (plan.skipped[reason] ?? 0) + 1;
            else plan.rows.push(row);
        }
        return plan;
    }

    /** Two clicks on Undo at once: only one of them goes on. */
    private async claimUndo(ctx: ScheduleControlContext, id: string): Promise<void> {
        const claimed = await this.activityLog.changeAction({
            id,
            userId: ctx.userId,
            from: SCHEDULES_PAUSED_TOGETHER,
            to: SCHEDULES_PAUSED_TOGETHER_UNDONE,
        });
        if (!claimed) throw alreadyUndone();
    }

    private async logUndo(
        ctx: ScheduleControlContext,
        bulkActionId: string,
        details: BatchDetails,
        result: Omit<ScheduleBulkUndoResult, 'bulkActionId'>,
    ): Promise<void> {
        const total = result.restored + result.skipped;
        try {
            await this.activityLog.log({
                userId: ctx.userId,
                tenantId: ctx.tenantId,
                organizationId: ctx.organizationId,
                actorKind: 'user',
                action: SCHEDULES_RESUMED_TOGETHER,
                actionType: ActivityActionType.SCHEDULE_RESUMED,
                status: ActivityStatus.COMPLETED,
                summary: `Resumed ${result.restored} of ${total} schedules paused together`,
                details: {
                    ...result,
                    total,
                    bulkActionId,
                    scope: details.scope,
                    forAgentId: details.forAgentId,
                    forAgentName: details.forAgentName,
                },
            });
        } catch (error) {
            this.logger.warn(`Could not log the undo of a pause: ${String(error)}`);
        }
    }
}

function assertConfirmed(scope: ScheduleBreakerScope, confirm: string | undefined): void {
    if (scope.scope !== 'workspace') return;
    if (confirm === SCHEDULE_PAUSE_ALL_WORD) return;
    throw new BadRequestException({
        code: SCHEDULE_CONFIRMATION_REQUIRED,
        message: `Pausing every schedule of the workspace needs confirm: "${SCHEDULE_PAUSE_ALL_WORD}".`,
    });
}

function assertPausable(count: number): void {
    if (count === 0) {
        throw new ConflictException({
            code: SCHEDULE_NOTHING_TO_PAUSE,
            message: 'No schedule is on that you can pause here.',
        });
    }
    if (count <= SCHEDULE_BULK_PAUSE_LIMIT) return;
    throw new ConflictException({
        code: SCHEDULE_SCOPE_TOO_LARGE,
        count,
        limit: SCHEDULE_BULK_PAUSE_LIMIT,
        message: `This covers up to ${SCHEDULE_BULK_PAUSE_LIMIT} schedules at once. You have ${count}. Pause the schedules of one agent at a time.`,
    });
}

function alreadyUndone(): ConflictException {
    return new ConflictException({
        code: ALREADY_UNDONE,
        message: 'This pause was undone already.',
    });
}

function filtersOf(scope: ScheduleBreakerScope): SchedulePageFilters {
    if (scope.scope === 'agent') return { agentId: scope.agentId };
    return {};
}

function agentIdsOf(scope: ScheduleBreakerScope): string[] {
    if (scope.scope === 'agent') return [scope.agentId];
    return [];
}

function canBePaused(row: ScheduleView): boolean {
    return row.enabled && row.controls?.pause === true;
}

/** A schedule that goes on running, so not one whose updates the deployment has switched off. */
function isLeftOut(row: ScheduleView): boolean {
    const isSwitchedOff = row.controls?.disabledReasons.pause === 'updatesSwitchedOff';
    const cannotBePaused = row.controls?.pause !== true;
    return row.enabled && cannotBePaused && !isSwitchedOff;
}

function isPaused(row: ScheduleView): boolean {
    return row.controls?.disabledReasons.pause === 'alreadyPaused';
}

function isHeartbeat(row: ScheduleView): boolean {
    return row.sourceType === 'agent_heartbeat';
}

function isMission(row: ScheduleView): boolean {
    return row.sourceType === 'mission_tick';
}

function agentNameOf(rows: ScheduleView[], scope: ScheduleBreakerScope): string | null {
    if (scope.scope !== 'agent') return null;
    return rows.find((row) => row.agentName)?.agentName ?? null;
}

/** Short on purpose: the list of 500 has to fit into one entry on every database. */
function markOf(row: ScheduleView): string {
    const state = [row.status, row.pausedAt ?? '', row.cadenceRaw ?? ''].join('|');
    return createHash('sha256').update(state).digest('hex').slice(0, 12);
}

function reasonToLeaveAlone(
    row: ScheduleView | undefined,
    mark: string,
): ScheduleUndoSkipReason | null {
    if (!row) return 'removed';
    if (!isPaused(row)) return 'changed';
    if (mark && mark !== markOf(row)) return 'changed';
    return null;
}

function pausedSummary(details: BatchDetails): string {
    const paused = `Paused ${schedulesInWords(details.pausedCount)}`;
    if (details.scope !== 'agent') return `${paused} of the workspace`;
    return `${paused} of ${details.forAgentName ?? 'an agent'}`;
}

function schedulesInWords(count: number): string {
    if (count === 1) return '1 schedule';
    return `${count} schedules`;
}

function batchDetailsOf(entry: ActivityLog | null): BatchDetails | null {
    if (!entry) return null;
    const isBatch =
        entry.action === SCHEDULES_PAUSED_TOGETHER ||
        entry.action === SCHEDULES_PAUSED_TOGETHER_UNDONE;
    const details = entry.details as BatchDetails | undefined;
    if (!isBatch || !details?.paused || !details.pausedAt) return null;
    return details;
}

function isOfWorkspace(entry: ActivityLog, ctx: ScheduleControlContext): boolean {
    return (entry.organizationId ?? null) === (ctx.organizationId ?? null);
}

function undoUntil(details: BatchDetails): Date {
    return new Date(new Date(details.pausedAt).getTime() + SCHEDULE_UNDO_WINDOW_MS);
}

function isTooLate(details: BatchDetails, now: Date): boolean {
    return now.getTime() > undoUntil(details).getTime();
}

function toBulkPause(bulkActionId: string, details: BatchDetails, now: Date): ScheduleBulkPause {
    const until = undoUntil(details);
    return {
        bulkActionId,
        scope: details.scope,
        agentId: details.forAgentId,
        agentName: details.forAgentName,
        pausedCount: details.pausedCount,
        pausedAt: details.pausedAt,
        undoUntil: until.toISOString(),
        undoSecondsLeft: Math.round((until.getTime() - now.getTime()) / 1000),
    };
}
