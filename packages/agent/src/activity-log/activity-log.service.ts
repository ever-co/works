import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { WorkGenerationHistoryRepository } from '../database/repositories/work-generation-history.repository';
import { ActivityLogRepository } from '../database/repositories/activity-log.repository';
import { WorkRepository } from '../database/repositories/work.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import type { OwnershipScope } from '../database/ownership-scope';
import { formatGenerationCountsSummary, formatStoredActivitySummary } from './activity-log-summary';
import { agentActivitySummary, storedAgentName } from './agent-activity-summary';
import { isUuid, referencedAgentId, storableActorLabel, withDerivedActor } from './feed-actor';
import { humanizeActionType } from './feed-narration';
import { analyticsActivityOf } from './analytics-activity';
import { runActivityKey } from './run-activity-key';
import {
    ActivityActionType,
    ActivityStatus,
    type CreateActivityLogDto,
    type ActivityLogQueryOptions,
} from '../entities/activity-log.types';
import type { ActivityLog } from '../entities/activity-log.entity';
import type { Work } from '../entities/work.entity';
import { GenerateStatusType } from '../entities/types';
import {
    ACTIVITY_LOG_ANALYTICS_DISPATCHER,
    type ActivityLogAnalyticsDispatcher,
} from './activity-log-analytics-dispatcher';

/** A record with the name of the Agent it is about: the one it kept, else the one of today. */
export type ActivityLogWithAgentName = ActivityLog & { agentName?: string };

@Injectable()
export class ActivityLogService {
    private readonly logger = new Logger(ActivityLogService.name);

    constructor(
        private readonly repository: ActivityLogRepository,
        private readonly workRepository: WorkRepository,
        private readonly generationHistoryRepository: WorkGenerationHistoryRepository,
        @Optional()
        @Inject(ACTIVITY_LOG_ANALYTICS_DISPATCHER)
        private readonly analyticsDispatcher?: ActivityLogAnalyticsDispatcher,
        /**
         * Live Feed — reads the acting agent's name so the record keeps the
         * name it had when it happened. Optional so a context without it
         * still writes every record, just without that captured name.
         */
        @Optional()
        private readonly agentRepository?: AgentRepository,
    ) {}

    formatGenerationSummary(counts?: {
        newItemsCount?: number | null;
        updatedItemsCount?: number | null;
        totalItemsCount?: number | null;
    }): string {
        return formatGenerationCountsSummary(counts);
    }

    formatSummary(
        activity: Pick<ActivityLog, 'actionType' | 'status' | 'summary' | 'details'>,
    ): string {
        return formatStoredActivitySummary(activity);
    }

    resolveGenerationActivityStatus(work?: Pick<Work, 'generateStatus'> | null): ActivityStatus {
        if (!work) {
            return ActivityStatus.FAILED;
        }

        switch (work.generateStatus?.status) {
            case GenerateStatusType.CANCELLED:
                return ActivityStatus.CANCELLED;
            case GenerateStatusType.ERROR:
                return ActivityStatus.FAILED;
            default:
                return ActivityStatus.COMPLETED;
        }
    }

    formatGenerationCompletionSummary(
        work: Pick<Work, 'name' | 'generateStatus'> | null | undefined,
        counts?: {
            newItemsCount?: number | null;
            updatedItemsCount?: number | null;
            totalItemsCount?: number | null;
        },
    ): string {
        if (!work) {
            return 'Generation state is no longer available for this work';
        }

        switch (work.generateStatus?.status) {
            case GenerateStatusType.CANCELLED:
                return `Generation cancelled for ${work.name}`;
            case GenerateStatusType.ERROR:
                return `Generation failed for ${work.name}`;
            default:
                return this.formatGenerationSummary(counts);
        }
    }

    private dispatchAnalytics(activity: ActivityLog) {
        if (!this.analyticsDispatcher) {
            return;
        }

        const event = analyticsActivityOf(activity);
        this.analyticsDispatcher.track(event).catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Activity analytics dispatch failed: ${message}`);
        });
    }

    async log(entry: CreateActivityLogDto, overrides?: { createdAt?: Date }): Promise<ActivityLog> {
        // Live Feed: stamp the acting agent from the reference the writer
        // already put in `details` when it passed no actor of its own, so
        // the per-agent filter reads an indexed column, and capture that
        // agent's name as it is now, so a later rename or deletion does not
        // rewrite what already happened. A payload with nothing to derive is
        // passed through as the same object.
        const completed = await this.withActorAndSummary(entry);
        const activity = await this.repository.create(completed, overrides);
        this.dispatchAnalytics(activity);
        this.logger.debug(
            `Activity logged: [${entry.actionType}] ${completed.summary} (user: ${entry.userId})`,
        );
        return activity;
    }

    /**
     * {@link log} for work that can be repeated: when the person already has a
     * record with this `ingestEventId`, that record is returned and nothing is
     * written. `since` is a time before which it can't exist.
     */
    async logOnce(
        entry: CreateActivityLogDto & { ingestEventId: string },
        since?: Date,
    ): Promise<ActivityLog> {
        const existing = await this.repository.findByUserAndIngestEventId(
            entry.userId,
            entry.ingestEventId,
            since,
        );
        return existing ?? this.log(entry);
    }

    /**
     * Write how a run ended. A run has one such record, whoever writes it: the
     * person who cancelled it, or the run itself. A later end replaces the one
     * before and moves to now; the same end told twice only adds its details.
     */
    async logRunEnd(
        runId: string,
        entry: CreateActivityLogDto,
        since?: Date,
    ): Promise<ActivityLog> {
        const ingestEventId = runActivityKey(runId, 'ended');
        const existing = await this.repository.findByUserAndIngestEventId(
            entry.userId,
            ingestEventId,
            since,
        );
        if (!existing) return this.log({ ...entry, ingestEventId });
        if (existing.actionType === entry.actionType) {
            const details = { ...existing.details, ...entry.details };
            return (await this.repository.update(existing.id, { details })) ?? existing;
        }
        const latest = await this.withActorAndSummary(entry);
        const moved = { ...latest, createdAt: new Date() };
        const replaced = await this.repository.update(existing.id, moved);
        if (!replaced) return existing;
        this.dispatchAnalytics(replaced);
        return replaced;
    }

    private async withActorAndSummary(entry: CreateActivityLogDto): Promise<CreateActivityLogDto> {
        const withActor = await this.withActorLabel(withDerivedActor(entry));
        return this.withWrittenSummary(withActor);
    }

    /**
     * Write the summary a writer left out, because it knew only the id of the
     * Agent. A name the record does not keep as its actor's stays in `details`,
     * so it still has one when the Agent is deleted.
     */
    private async withWrittenSummary(entry: CreateActivityLogDto): Promise<CreateActivityLogDto> {
        if (entry.summary) return entry;
        const agentId = referencedAgentId(entry.details);
        if (agentId === null) {
            return { ...entry, summary: humanizeActionType(entry.actionType) };
        }
        const stored = storedAgentName(entry);
        if (stored !== null) {
            return { ...entry, summary: agentActivitySummary(entry.actionType, stored) };
        }
        const names = await this.agentNamesOf(entry.userId, [agentId]);
        const agentName = names.get(agentId);
        const summary = agentActivitySummary(entry.actionType, agentName);
        if (!agentName) return { ...entry, summary };
        return { ...entry, summary, details: { ...entry.details, agentName } };
    }

    /** The names these Agents of the person have today. A failed read names none of them. */
    private async agentNamesOf(userId: string, agentIds: string[]): Promise<Map<string, string>> {
        const names = new Map<string, string>();
        if (!this.agentRepository || agentIds.length === 0) return names;
        try {
            const agents = await this.agentRepository.findManyByIdsForUser(userId, agentIds);
            for (const agent of agents ?? []) {
                names.set(agent.id, agent.name);
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Could not read the names of ${agentIds.length} Agents: ${message}`);
        }
        return names;
    }

    /** Records written before they kept the Agent's name get the one it has today. */
    private async withAgentNames(
        userId: string,
        activities: ActivityLog[],
    ): Promise<ActivityLogWithAgentName[]> {
        const nameless = activities
            .filter((activity) => storedAgentName(activity) === null)
            .map((activity) => referencedAgentId(activity.details))
            .filter((agentId): agentId is string => agentId !== null);
        const today = await this.agentNamesOf(userId, [...new Set(nameless)]);
        return activities.map((activity) => {
            const agentId = referencedAgentId(activity.details);
            if (agentId === null) return activity;
            const agentName = storedAgentName(activity) ?? today.get(agentId);
            return agentName ? { ...activity, agentName } : activity;
        });
    }

    /**
     * Capture the acting agent's current name on a record about to be
     * written. A label the caller passed wins (cut to the column's length);
     * a failed lookup never fails the write — the record is kept, and the
     * feed falls back to the agent's name at read time.
     */
    private async withActorLabel(entry: CreateActivityLogDto): Promise<CreateActivityLogDto> {
        const passed = storableActorLabel(entry.actorLabel);
        if (passed) {
            return passed === entry.actorLabel ? entry : { ...entry, actorLabel: passed };
        }
        if (entry.actorKind !== 'agent' || !isUuid(entry.actorAgentId) || !this.agentRepository) {
            return entry;
        }
        try {
            const [agent] = await this.agentRepository.findManyByIdsForUser(entry.userId, [
                entry.actorAgentId,
            ]);
            const label = storableActorLabel(agent?.name);
            return label ? { ...entry, actorLabel: label } : entry;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Could not capture the acting agent's name: ${message}`);
            return entry;
        }
    }

    /**
     * Persist an event POSTed by a deployed directory site (EW-120).
     *
     * Idempotent by `(workId, eventId)` — a retry from the website lands on
     * the same row instead of creating duplicates. The attribution `userId`
     * is the Work owner so the event surfaces in their per-Work Activity
     * Feed without authenticating the end-user that triggered it.
     */
    async ingestFromWebsite(payload: {
        workId: string;
        eventId: string;
        actionType: ActivityActionType;
        occurredAt: Date;
        summary: string;
        metadata?: Record<string, unknown>;
    }): Promise<ActivityLog> {
        const existing = await this.repository.findByWorkAndIngestEventId(
            payload.workId,
            payload.eventId,
        );
        if (existing) {
            return existing;
        }

        const work = await this.workRepository.findById(payload.workId);
        if (!work) {
            throw new Error(`Work ${payload.workId} not found`);
        }

        // Clamp future timestamps to "now" so a misbehaving template
        // can't pin a row above every genuine event by sending
        // `occurredAt: 2099-01-01`. The original value is preserved in
        // `metadata.occurredAt` for forensics.
        const now = new Date();
        const createdAt = payload.occurredAt > now ? now : payload.occurredAt;

        // Pin `createdAt` to the website's `occurredAt` so the feed
        // orders by "when it happened" rather than "when the platform
        // got around to recording it". TypeORM's @CreateDateColumn only
        // auto-populates when the value is left undefined.

        // Security: cap summary to 480 chars to stay safely under the DB
        // varchar(500) column limit and prevent oversized strings causing
        // unexpected truncation or ORM errors.
        const safeSummary =
            payload.summary.length > 480 ? payload.summary.slice(0, 480) : payload.summary;

        // Security: reject metadata blobs that would consume excessive memory
        // when serialised and later deserialised for the AI prompt segment.
        // 8 KB is generous for all legitimate website event metadata.
        const rawMetadata = payload.metadata ?? {};
        if (JSON.stringify(rawMetadata).length > 8192) {
            throw new Error(
                `Ingest event metadata for work ${payload.workId} exceeds the 8 KB size limit`,
            );
        }

        try {
            return await this.log(
                {
                    userId: work.userId,
                    workId: payload.workId,
                    actionType: payload.actionType,
                    action: `website.${payload.actionType}`,
                    status: ActivityStatus.COMPLETED,
                    summary: safeSummary,
                    metadata: {
                        ...rawMetadata,
                        occurredAt: payload.occurredAt.toISOString(),
                    },
                    ingestEventId: payload.eventId,
                },
                { createdAt },
            );
        } catch (error) {
            // The check-then-insert above isn't atomic: two concurrent
            // retries with the same (workId, eventId) can both pass the
            // existence check and race to INSERT. The second one trips the
            // partial unique index. Treat that as the idempotent outcome
            // it should have been and return the row that won the race.
            if (this.isUniqueViolation(error)) {
                const winner = await this.repository.findByWorkAndIngestEventId(
                    payload.workId,
                    payload.eventId,
                );
                if (winner) return winner;
            }
            throw error;
        }
    }

    private isUniqueViolation(error: unknown): boolean {
        if (!error || typeof error !== 'object') return false;
        const driverCode = (error as { driverError?: { code?: string } }).driverError?.code;
        const topCode = (error as { code?: string }).code;
        // Cross-driver unique-constraint codes:
        //   Postgres: 23505 (unique_violation)
        //   MySQL:    ER_DUP_ENTRY (numeric 1062)
        //   SQLite:   SQLITE_CONSTRAINT (CI runs SQLite, so this catches
        //             the race in tests too)
        // Same convention as NotificationService.isUniqueConstraintError.
        const codes = ['23505', 'ER_DUP_ENTRY', 'SQLITE_CONSTRAINT'];
        return codes.includes(driverCode as string) || codes.includes(topCode as string);
    }

    async updateStatus(
        id: string,
        status: ActivityStatus,
        details?: Record<string, any>,
        updates?: Partial<Pick<ActivityLog, 'action' | 'summary' | 'metadata'>>,
    ): Promise<ActivityLog | null> {
        const updateData: Partial<ActivityLog> = { status };
        if (details) {
            updateData.details = details;
        }
        if (updates) {
            Object.assign(updateData, updates);
        }
        const activity = await this.repository.update(id, updateData);
        if (activity) {
            this.dispatchAnalytics(activity);
        }
        return activity;
    }

    async reconcileStaleGenerationActivities(userId: string): Promise<number> {
        try {
            const activities = await this.repository.findInProgressGenerationsByUserId(userId);

            if (activities.length === 0) {
                return 0;
            }

            const works = await this.workRepository.findByIds(
                activities
                    .map((activity) => activity.workId)
                    .filter((workId): workId is string => !!workId),
            );
            const worksById = new Map(works.map((work) => [work.id, work]));

            let reconciledCount = 0;

            for (const activity of activities) {
                try {
                    if (!activity.workId || activity.actionType !== ActivityActionType.GENERATION) {
                        continue;
                    }

                    const work = worksById.get(activity.workId);

                    if (work?.generateStatus?.status === GenerateStatusType.GENERATING) {
                        continue;
                    }

                    const latestHistory = activity.workId
                        ? await this.generationHistoryRepository.findLatestCompletedByWork(
                              activity.workId,
                          )
                        : null;
                    const resolvedStatus = this.resolveGenerationActivityStatus(work);
                    const summary = this.formatGenerationCompletionSummary(work, latestHistory);
                    const existingDetails =
                        activity.details &&
                        typeof activity.details === 'object' &&
                        !Array.isArray(activity.details)
                            ? activity.details
                            : {};

                    const updated = await this.updateStatus(
                        activity.id,
                        resolvedStatus,
                        {
                            ...existingDetails,
                            itemsCount: latestHistory?.totalItemsCount ?? work?.itemsCount ?? 0,
                            newItemsCount: latestHistory?.newItemsCount ?? 0,
                            updatedItemsCount: latestHistory?.updatedItemsCount ?? 0,
                            generateStatus: work?.generateStatus ?? null,
                        },
                        {
                            action: 'generation.completed',
                            summary,
                        },
                    );

                    if (updated) {
                        reconciledCount += 1;
                    }
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    this.logger.warn(
                        `Failed to reconcile stale generation activity ${activity.id}: ${message}`,
                    );
                }
            }

            if (reconciledCount > 0) {
                this.logger.debug(
                    `Reconciled ${reconciledCount} stale in-progress generation activit${
                        reconciledCount === 1 ? 'y' : 'ies'
                    } for user ${userId}`,
                );
            }

            return reconciledCount;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(
                `Failed to reconcile stale generation activities for user ${userId}: ${message}`,
            );
            return 0;
        }
    }

    async findAll(
        query: ActivityLogQueryOptions,
    ): Promise<{ activities: ActivityLogWithAgentName[]; total: number }> {
        const { activities, total } = await this.repository.findByUserId(query);
        return { activities: await this.withAgentNames(query.userId, activities), total };
    }

    /**
     * Per-Work activity lookup that bypasses the `userId` filter. Use for
     * the work-scoped Activity Feed; access must have been verified
     * upstream (controller layer). See repository docstring for context.
     *
     * `actionType` accepts an array — a single `IN (...)` query replaces
     * the previous per-type fan-out so the feed aggregator can pass the
     * full per-source limit without multiplying it by the number of
     * action types in the category.
     */
    async findByWork(options: {
        workId: string;
        actionType?: ActivityActionType | ActivityActionType[];
        dateFrom?: Date;
        dateTo?: Date;
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        return this.repository.findByWork(options);
    }

    /**
     * Per-Agent lifecycle events (paused / resumed / …) for the Agent
     * activity feed. User-scoped; matches rows stamped with
     * `details.resourceId = agentId` by the agents controller.
     */
    async findAgentEvents(options: {
        userId: string;
        agentId: string;
        actionTypes: ActivityActionType[];
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        return this.repository.findAgentEvents(options);
    }

    /**
     * Tasks upgrades — the per-Task activity feed. User-scoped; matches
     * rows stamped with `details.resourceType`/`details.resourceId` by
     * the task-domain writers.
     */
    async findResourceEvents(options: {
        userId: string;
        resourceType: string;
        resourceId: string;
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        return this.repository.findResourceEvents(options);
    }

    /**
     * What everybody did to one record. The caller checks first that the reader may open it; see
     * {@link ActivityLogRepository.findResourceEventsForReader} for the rows this leaves out.
     */
    async findResourceEventsForReader(options: {
        readerId: string;
        ownerId: string;
        scope: OwnershipScope;
        since: Date;
        resourceType: string;
        resourceId: string;
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        return this.repository.findResourceEventsForReader(options);
    }

    /**
     * The records that name one Mission (`details.missionId`), newest first.
     * User-scoped; the caller checks first that the Mission is this user's.
     */
    async findMissionEvents(options: {
        userId: string;
        missionId: string;
        actionTypes: readonly ActivityActionType[];
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        return this.repository.findMissionEvents(options);
    }

    async countRunning(userId: string): Promise<number> {
        return this.repository.countByStatus(userId, 'in_progress' as ActivityStatus);
    }

    async summarizeStatuses(userId: string): Promise<Record<ActivityStatus, number>> {
        return this.repository.countByStatuses(userId);
    }

    async findById(id: string): Promise<ActivityLog | null> {
        return this.repository.findById(id);
    }

    /** The entries of one `action` a person wrote since a moment, newest first. */
    async findRecentByAction(options: {
        userId: string;
        action: string;
        since: Date;
        limit: number;
    }): Promise<ActivityLog[]> {
        return this.repository.findRecentByAction(options);
    }

    /** True for the one caller that renamed the entry. */
    async changeAction(options: {
        id: string;
        userId: string;
        from: string;
        to: string;
    }): Promise<boolean> {
        return this.repository.changeAction(options);
    }

    /** Rewrites what an entry says about itself, once its work is finished. */
    async updateEntry(
        id: string,
        data: { summary: string; details: Record<string, unknown> },
    ): Promise<ActivityLog | null> {
        return this.repository.update(id, data);
    }

    async findByIdAndUserId(id: string, userId: string): Promise<ActivityLogWithAgentName | null> {
        const activity = await this.repository.findByIdAndUserId(id, userId);
        if (!activity) return null;
        const [named] = await this.withAgentNames(userId, [activity]);
        return named;
    }

    async findLatestByUserWorkActionStatus(params: {
        userId: string;
        workId: string;
        actionType: ActivityActionType;
        status: ActivityStatus;
    }): Promise<ActivityLog | null> {
        return this.repository.findLatestByUserWorkActionStatus(params);
    }

    async findByWorkDeployment(params: {
        workId: string;
        deploymentId: string;
        actionType: ActivityActionType;
        status: ActivityStatus;
    }): Promise<ActivityLog[]> {
        return this.repository.findByWorkDeployment(params);
    }

    async exportCsv(query: ActivityLogQueryOptions): Promise<string> {
        const activities = await this.repository.findByUserIdForExport({
            ...query,
            limit: 10000,
            offset: 0,
        });

        const headers = ['Date', 'Action Type', 'Action', 'Status', 'Work', 'Summary'].join(',');

        const rows = activities.map((a) => {
            const workName = csvSafeCell((a.work?.name || '').replace(/"/g, '""'));
            const summary = csvSafeCell(this.formatSummary(a).replace(/"/g, '""'));
            // Formula-injection defense: run every exported cell through
            // csvSafeCell, not just workName/summary. actionType/action/status
            // are currently enum-derived (safe) values, but the export covers
            // ALL activity rows — guarding here future-proofs against any
            // upstream code path that ever stores user-influenced content in
            // these columns. createdAt is an ISO timestamp (always digit-led),
            // so it can never start a formula and is left as-is.
            return [
                a.createdAt.toISOString(),
                csvSafeCell(a.actionType),
                csvSafeCell(a.action),
                csvSafeCell(a.status),
                `"${workName}"`,
                `"${summary}"`,
            ].join(',');
        });

        return [headers, ...rows].join('\n');
    }
}

/**
 * CSV-injection defense: if a user-controlled cell begins with `=`, `+`,
 * `-`, `@`, TAB or CR, spreadsheet software (Excel, Numbers, Google
 * Sheets) interprets it as a formula on open. Prefix such cells with a
 * single quote so the formula is rendered as text. Wrapping in double
 * quotes is NOT sufficient — spreadsheets unwrap them and re-evaluate.
 */
function csvSafeCell(value: string): string {
    if (!value) return value;
    if (/^[=+\-@\t\r]/.test(value)) {
        return `'${value}`;
    }
    return value;
}
