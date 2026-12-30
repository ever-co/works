import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    Brackets,
    MoreThanOrEqual,
    Repository,
    type FindOptionsWhere,
    type SelectQueryBuilder,
} from 'typeorm';
import { ActivityLog } from '../../entities/activity-log.entity';
import { buildCaseInsensitiveLikeClause, prepareCaseInsensitiveContainsPattern } from '../utils';
import { ownershipSqlPredicate, type OwnershipScope } from '../ownership-scope';
import { withoutNulCharacters } from '../../utils/sanitize.util';
import type {
    ActivityLogQueryOptions,
    ActivityActionType,
    ActivityFeedKindFilter,
    ActivityFeedPosition,
    ActivityFeedPositionQuery,
    ActivityFeedQueryOptions,
    ActivityStatus,
    CreateActivityLogDto,
} from '../../entities/activity-log.types';

/** One page of the Live Feed as the repository returns it. */
export interface ActivityFeedPageRows {
    /** Newest first; at most `limit` rows. */
    rows: ActivityLog[];
    /**
     * The row's ordering timestamp exactly as the store holds it, keyed by row
     * id, for building the next keyset cursor: Postgres' microsecond text, or
     * sqlite's stored text. A JS `Date` round-trip would round one and pad the
     * other — and a padded key sorts after the row it came from, so the cursor
     * would match its own row and the page would never advance.
     *
     * On those two engines it is only ever the store's own key: a row the
     * store gave none for is ABSENT rather than carrying a re-derived one, so
     * the caller mints no cursor and the feed ends instead of repeating its
     * head. Any other driver has no known stored text form, so its key is
     * derived from the hydrated row — see {@link
     * ActivityLogRepository.findFeedPage}.
     */
    sortKeys: Map<string, string>;
    hasMore: boolean;
}

/** A row's place in the feed, with its timestamp as every other read hydrates it. */
export interface ActivityFeedRowPosition extends ActivityFeedPosition {
    at: Date;
}

/** What an away summary reads of a row: no `details`, which can be large. */
export type ActivityFeedScanRow = Pick<
    ActivityLog,
    'id' | 'actionType' | 'status' | 'actorKind' | 'actorAgentId' | 'actorLabel' | 'createdAt'
>;

/** One bounded read of {@link ActivityLogRepository.scanFeedRows}. */
export interface ActivityFeedScan {
    /** Newest first; at most `limit` rows. */
    rows: ActivityFeedScanRow[];
    hasMore: boolean;
    /** The places of the newest and the oldest row read, or `null` without rows. */
    newest: ActivityFeedPosition | null;
    oldest: ActivityFeedPosition | null;
}

/** Entries attributed to one agent inside a window. */
export interface ActivityFeedActorCount {
    agentId: string;
    count: number;
    /** ISO timestamp of the newest attributed entry. */
    lastActivityAt: string | null;
}

/** The fields actor attribution reads from a row with no stamped actor agent. */
export type ActivityFeedLegacyActorRow = Pick<
    ActivityLog,
    'id' | 'actionType' | 'actorKind' | 'actorAgentId' | 'details' | 'createdAt'
>;

/** One bounded read of {@link ActivityLogRepository.findFeedLegacyActorRows}. */
export interface ActivityFeedLegacyActorQuery {
    since: Date;
    /**
     * Action types a person performs. A row of one of these with no actor
     * stamped names its agent as the subject, never the actor, so it is not
     * read at all.
     */
    personActionTypes: readonly string[];
    /** Keyset position: only rows whose id sorts after this one. */
    afterId: string | null;
    limit: number;
}

type ActivityQueryBuilder = SelectQueryBuilder<ActivityLog>;

/** Placeholder for an empty `IN (...)` list, which is not valid SQL. */
const NO_MATCH = ['__none__'];

/**
 * A feed cursor key (`YYYY-MM-DDTHH:MM:SS[.fff…]`) rewritten into the text form
 * the sqlite family stores a `datetime` column as: a space separator, no zone
 * marker, and the fractional part exactly as the row carries it.
 *
 * `@CreateDateColumn()` takes the driver's `datetime('now')` default, which
 * writes SECOND precision (`'2026-09-16 13:45:34'`). Binding a JS `Date` back
 * renders it through `DateUtils.mixedDateToUtcDatetimeString`, which always
 * appends `.SSS` — and the column holds non-numeric TEXT, so SQLite compares
 * lexicographically: `'…:34'` sorts BEFORE `'…:34.000'`, which makes
 * `createdAt < :cursor` true for the cursor row itself. The page then never
 * advances and the feed re-reads its own head forever.
 */
function toSqliteStoredTimestamp(key: string): string {
    return key.replace('T', ' ').replace(/Z$/, '');
}

/** The shape `encodeFeedCursor` mints and `decodeFeedCursor` accepts. */
const FEED_SORT_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/;

/**
 * The row as it is stored. A summary can carry a website's or a tool's text,
 * and PostgreSQL refuses a NUL character in it.
 */
function withStorableSummary<T extends { summary?: string }>(data: T): T {
    if (typeof data.summary !== 'string') {
        return data;
    }
    return { ...data, summary: withoutNulCharacters(data.summary) };
}

@Injectable()
export class ActivityLogRepository {
    constructor(
        @InjectRepository(ActivityLog)
        private readonly repository: Repository<ActivityLog>,
    ) {}

    async create(
        data: CreateActivityLogDto,
        overrides?: { createdAt?: Date },
    ): Promise<ActivityLog> {
        const entry = this.repository.create({
            ...withStorableSummary(data),
            ...(overrides?.createdAt ? { createdAt: overrides.createdAt } : {}),
        });
        return this.repository.save(entry);
    }

    async update(id: string, data: Partial<ActivityLog>): Promise<ActivityLog | null> {
        await this.repository.update(id, withStorableSummary(data));
        return this.findById(id);
    }

    async findById(id: string): Promise<ActivityLog | null> {
        return this.repository.findOne({
            where: { id },
            relations: ['work'],
        });
    }

    async findByIdAndUserId(id: string, userId: string): Promise<ActivityLog | null> {
        return this.repository.findOne({
            where: { id, userId },
            relations: ['work'],
        });
    }

    /**
     * The entries of one `action` a person wrote since a moment, newest first. `since` keeps the
     * read on the `(userId, createdAt)` index.
     */
    async findRecentByAction(options: {
        userId: string;
        action: string;
        since: Date;
        limit: number;
    }): Promise<ActivityLog[]> {
        const { userId, action, since, limit } = options;
        return this.repository.find({
            where: { userId, action, createdAt: MoreThanOrEqual(since) },
            order: { createdAt: 'DESC', id: 'DESC' },
            take: limit,
        });
    }

    /** Renames an entry only while it still has the old name, so one of two callers wins. */
    async changeAction(options: {
        id: string;
        userId: string;
        from: string;
        to: string;
    }): Promise<boolean> {
        const { id, userId, from, to } = options;
        const result = await this.repository.update({ id, userId, action: from }, { action: to });
        return (result.affected ?? 0) > 0;
    }

    async findByWorkAndIngestEventId(
        workId: string,
        ingestEventId: string,
    ): Promise<ActivityLog | null> {
        return this.repository.findOne({
            where: { workId, ingestEventId },
        });
    }

    /** `since` keeps the lookup on the recent rows of a person with a long history. */
    async findByUserAndIngestEventId(
        userId: string,
        ingestEventId: string,
        since?: Date,
    ): Promise<ActivityLog | null> {
        const where: FindOptionsWhere<ActivityLog> = { userId, ingestEventId };
        if (since) where.createdAt = MoreThanOrEqual(since);
        return this.repository.findOne({ where });
    }

    /**
     * Per-Work activity-log lookup that intentionally ignores `userId`.
     *
     * The Activity Feed tab is scoped by `workId` and access is enforced
     * upstream by `WorkOwnershipService.ensureAccess` (controller layer).
     * Filtering by `userId` here would drop rows attributed to other
     * collaborators on the same Work — including the website-ingested
     * rows that EW-120 attributes to the Work owner — making them
     * invisible to members.
     */
    async findByWork(options: {
        workId: string;
        /**
         * Filter by a single action type or a set of types (issues a single
         * `IN (...)` query instead of N parallel queries). Accepting an
         * array lets the feed aggregator avoid the per-type fan-out that
         * previously multiplied the row budget.
         */
        actionType?: ActivityActionType | ActivityActionType[];
        dateFrom?: Date;
        dateTo?: Date;
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .leftJoinAndSelect('activity.work', 'work')
            .where('activity.workId = :workId', { workId: options.workId })
            .orderBy('activity.createdAt', 'DESC');

        if (options.actionType) {
            if (Array.isArray(options.actionType)) {
                if (options.actionType.length > 0) {
                    qb.andWhere('activity.actionType IN (:...actionTypes)', {
                        actionTypes: options.actionType,
                    });
                }
            } else {
                qb.andWhere('activity.actionType = :actionType', {
                    actionType: options.actionType,
                });
            }
        }
        if (options.dateFrom) {
            qb.andWhere('activity.createdAt >= :dateFrom', { dateFrom: options.dateFrom });
        }
        if (options.dateTo) {
            qb.andWhere('activity.createdAt <= :dateTo', { dateTo: options.dateTo });
        }

        const limit = Math.min(options.limit ?? 25, 100);
        const offset = options.offset ?? 0;

        const [activities, total] = await qb.take(limit).skip(offset).getManyAndCount();
        return { activities, total };
    }

    /**
     * Per-Agent lifecycle events (AGENT_PAUSED / AGENT_RESUMED / …) for
     * the /agents/[id]/activity feed. The activity log has no dedicated
     * `agentId` column — agent writers (AgentsController.tryLog) stamp
     * `details.resourceId` instead — so this matches on the serialized
     * `"resourceId":"<agentId>"` JSON fragment. `details` is a
     * `simple-json` (text) column, which makes LIKE portable across
     * postgres/sqlite; the userId + actionType predicates keep the
     * scanned set small.
     */
    async findAgentEvents(options: {
        userId: string;
        agentId: string;
        actionTypes: ActivityActionType[];
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        if (options.actionTypes.length === 0) return { activities: [], total: 0 };
        const limit = Math.min(options.limit ?? 25, 100);
        const offset = options.offset ?? 0;
        // The id lands inside the LIKE pattern, where `%` / `_` are
        // wildcards — escape them (and the escape char itself) so the
        // needle only ever matches the literal id. The controller path
        // guarantees a UUID, but this is a public repository method and
        // an unvalidated id must not be able to widen the match. The
        // explicit ESCAPE keeps the behaviour portable: sqlite's LIKE
        // has no default escape character.
        const escapedAgentId = options.agentId.replace(/[\\%_]/g, '\\$&');
        const [activities, total] = await this.repository
            .createQueryBuilder('activity')
            .where('activity.userId = :userId', { userId: options.userId })
            .andWhere('activity.actionType IN (:...actionTypes)', {
                actionTypes: options.actionTypes,
            })
            .andWhere("activity.details LIKE :needle ESCAPE '\\'", {
                needle: `%"resourceId":"${escapedAgentId}"%`,
            })
            .orderBy('activity.createdAt', 'DESC')
            .take(limit)
            .skip(offset)
            .getManyAndCount();
        return { activities, total };
    }

    /**
     * Tasks upgrades — the per-Task activity feed. Task-domain writers
     * (`TasksService.logActivity`) stamp `details.resourceType='task'` +
     * `details.resourceId=<taskId>`; like {@link findAgentEvents} this
     * matches the serialized JSON fragments (portable LIKE on the
     * `simple-json` text column), scoped by userId so the scan stays
     * small and owner-bounded.
     */
    async findResourceEvents(options: {
        userId: string;
        resourceType: string;
        resourceId: string;
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        const limit = Math.min(options.limit ?? 25, 100);
        const offset = options.offset ?? 0;
        // Escape LIKE wildcards in both needles (see findAgentEvents).
        const escape = (value: string) => value.replace(/[\\%_]/g, '\\$&');
        const [activities, total] = await this.repository
            .createQueryBuilder('activity')
            .where('activity.userId = :userId', { userId: options.userId })
            .andWhere("activity.details LIKE :typeNeedle ESCAPE '\\'", {
                typeNeedle: `%"resourceType":"${escape(options.resourceType)}"%`,
            })
            .andWhere("activity.details LIKE :idNeedle ESCAPE '\\'", {
                idNeedle: `%"resourceId":"${escape(options.resourceId)}"%`,
            })
            .orderBy('activity.createdAt', 'DESC')
            .take(limit)
            .skip(offset)
            .getManyAndCount();
        return { activities, total };
    }

    /**
     * What everybody did to one record, for a reader the caller already admitted to it. Bounded by
     * the record's own workspace, so the match on `details` never reads the whole table:
     *
     *  - the reader's own rows, exactly as {@link findResourceEvents} finds them;
     *  - every row filed in the record's Organization since `since`;
     *  - the owner's rows without any workspace, which writers left before they stamped one.
     *
     * A row about the record in another Organization, or in the personal workspace of somebody
     * else, is in none of the three. The id breaks a tie between two rows of the same second.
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
        const limit = Math.min(options.limit ?? 25, 100);
        const offset = options.offset ?? 0;
        const escape = (value: string) => value.replace(/[\\%_]/g, '\\$&');
        const isInOrganization = Boolean(options.scope.organizationId);
        const workspace = ownershipSqlPredicate('activity', options.scope, 'resource');

        const [activities, total] = await this.repository
            .createQueryBuilder('activity')
            .where("activity.details LIKE :typeNeedle ESCAPE '\\'", {
                typeNeedle: `%"resourceType":"${escape(options.resourceType)}"%`,
            })
            .andWhere("activity.details LIKE :idNeedle ESCAPE '\\'", {
                idNeedle: `%"resourceId":"${escape(options.resourceId)}"%`,
            })
            .andWhere(
                new Brackets((rows) => {
                    rows.where('activity.userId = :readerId', { readerId: options.readerId });
                    if (isInOrganization && workspace) {
                        rows.orWhere(`(${workspace.clause} AND activity.createdAt >= :since)`, {
                            ...workspace.parameters,
                            since: options.since,
                        });
                    }
                    rows.orWhere(
                        '(activity.userId = :ownerId AND activity.organizationId IS NULL AND activity.tenantId IS NULL)',
                        { ownerId: options.ownerId },
                    );
                }),
            )
            .orderBy('activity.createdAt', 'DESC')
            .addOrderBy('activity.id', 'DESC')
            .take(limit)
            .skip(offset)
            .getManyAndCount();
        return { activities, total };
    }

    /**
     * The records that name one Mission, for the Mission page's Activity box.
     * Their writers stamp `details.missionId`, matched like the Agent's
     * `resourceId` in {@link findAgentEvents}. The id breaks a tie between two
     * records of the same second, so "Show more" never skips one.
     */
    async findMissionEvents(options: {
        userId: string;
        missionId: string;
        actionTypes: readonly ActivityActionType[];
        limit?: number;
        offset?: number;
    }): Promise<{ activities: ActivityLog[]; total: number }> {
        if (options.actionTypes.length === 0) return { activities: [], total: 0 };
        const limit = Math.min(options.limit ?? 25, 100);
        const offset = options.offset ?? 0;
        const escapedMissionId = options.missionId.replace(/[\\%_]/g, '\\$&');
        const [activities, total] = await this.repository
            .createQueryBuilder('activity')
            .where('activity.userId = :userId', { userId: options.userId })
            .andWhere('activity.actionType IN (:...actionTypes)', {
                actionTypes: options.actionTypes,
            })
            .andWhere("activity.details LIKE :needle ESCAPE '\\'", {
                needle: `%"missionId":"${escapedMissionId}"%`,
            })
            .orderBy('activity.createdAt', 'DESC')
            .addOrderBy('activity.id', 'DESC')
            .take(limit)
            .skip(offset)
            .getManyAndCount();
        return { activities, total };
    }

    async findLatestByUserWorkActionStatus(params: {
        userId: string;
        workId: string;
        actionType: ActivityActionType;
        status: ActivityStatus;
    }): Promise<ActivityLog | null> {
        return this.repository.findOne({
            where: {
                userId: params.userId,
                workId: params.workId,
                actionType: params.actionType,
                status: params.status,
            },
            order: { createdAt: 'DESC' },
            relations: ['work'],
        });
    }

    /**
     * The rows one deployment opened: its dispatch and, for a rollback, the
     * rollback's own row. Matched on the `details.deploymentId` they record
     * (the portable LIKE of {@link findResourceEvents}) and not on the user:
     * a member's rollback is filed under the member, its dispatch under the
     * Work's owner.
     */
    async findByWorkDeployment(params: {
        workId: string;
        deploymentId: string;
        actionType: ActivityActionType;
        status: ActivityStatus;
    }): Promise<ActivityLog[]> {
        const escapedDeploymentId = params.deploymentId.replace(/[\\%_]/g, '\\$&');
        return this.repository
            .createQueryBuilder('activity')
            .where('activity.workId = :workId', { workId: params.workId })
            .andWhere('activity.actionType = :actionType', { actionType: params.actionType })
            .andWhere('activity.status = :status', { status: params.status })
            .andWhere("activity.details LIKE :needle ESCAPE '\\'", {
                needle: `%"deploymentId":"${escapedDeploymentId}"%`,
            })
            .orderBy('activity.createdAt', 'DESC')
            .getMany();
    }

    async findInProgressGenerationsByUserId(userId: string): Promise<ActivityLog[]> {
        return this.repository.find({
            where: {
                userId,
                actionType: 'generation' as ActivityActionType,
                status: 'in_progress' as ActivityStatus,
            },
            order: { createdAt: 'DESC' },
        });
    }

    async findByUserId(
        options: ActivityLogQueryOptions,
    ): Promise<{ activities: ActivityLog[]; total: number }> {
        return this.findByUserIdWithLimit(options, true);
    }

    async findByUserIdForExport(options: ActivityLogQueryOptions): Promise<ActivityLog[]> {
        const { activities } = await this.findByUserIdWithLimit(options, false);
        return activities;
    }

    private async findByUserIdWithLimit(
        options: ActivityLogQueryOptions,
        enforceCap: boolean,
    ): Promise<{ activities: ActivityLog[]; total: number }> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .leftJoinAndSelect('activity.work', 'work')
            .where('activity.userId = :userId', { userId: options.userId })
            .orderBy('activity.createdAt', 'DESC');

        if (options.actionType) {
            qb.andWhere('activity.actionType = :actionType', { actionType: options.actionType });
        }

        if (options.workId) {
            qb.andWhere('activity.workId = :workId', {
                workId: options.workId,
            });
        }

        if (options.status) {
            qb.andWhere('activity.status = :status', { status: options.status });
        }

        if (options.dateFrom) {
            qb.andWhere('activity.createdAt >= :dateFrom', { dateFrom: options.dateFrom });
        }

        if (options.dateTo) {
            qb.andWhere('activity.createdAt <= :dateTo', { dateTo: options.dateTo });
        }

        if (options.search) {
            const searchPattern = prepareCaseInsensitiveContainsPattern(options.search);
            if (searchPattern) {
                qb.andWhere(
                    new Brackets((searchQb) => {
                        searchQb
                            .where(buildCaseInsensitiveLikeClause('activity.summary'), {
                                search: searchPattern,
                            })
                            .orWhere(buildCaseInsensitiveLikeClause('work.name'), {
                                search: searchPattern,
                            });
                    }),
                );
            }
        }

        const requestedLimit = options.limit || 25;
        const limit = enforceCap ? Math.min(requestedLimit, 100) : requestedLimit;
        const offset = options.offset || 0;

        const [activities, total] = await qb.take(limit).skip(offset).getManyAndCount();

        return { activities, total };
    }

    /**
     * Live Feed — one keyset page, newest first.
     *
     * Ordered by `(createdAt DESC, id DESC)` and continued with a strict
     * "older than this `(createdAt, id)` pair" predicate, never OFFSET: rows
     * written at the head of the feed between two reads cannot shift a page
     * boundary, so nothing is skipped or repeated. The predicate is the
     * expanded `a < x OR (a = x AND b < y)` form, portable across Postgres
     * and better-sqlite3 (mirrors `AgentRunLogRepository.findTimelineByRun`).
     *
     * The sort key a cursor carries is read from the store's own text ONLY on
     * the two engines whose stored form is known (Postgres and the sqlite
     * family). `DatabaseType` also admits mysql/mariadb, which share neither
     * that text form nor the identifier quoting it needs, so every other
     * driver keeps the fully portable path: no driver-specific raw select, the
     * cursor bound as a typed `Date`, and the key derived from the hydrated
     * row.
     *
     * Always bounded by the owner AND the request's ownership scope; the
     * scope is a separate argument so no filter object can widen it.
     * Reads `limit + 1` rows to answer `hasMore` without a COUNT.
     */
    async findFeedPage(
        options: ActivityFeedQueryOptions,
        ownershipScope: OwnershipScope,
    ): Promise<ActivityFeedPageRows> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .leftJoin('activity.work', 'work')
            .addSelect(['work.id', 'work.name']);
        this.applyFeedFilters(qb, options, ownershipScope);
        const storedSortKey = this.addFeedSortKeySelect(qb);

        qb.orderBy('activity.createdAt', 'DESC')
            .addOrderBy('activity.id', 'DESC')
            .limit(options.limit + 1);

        const { entities, raw } = await qb.getRawAndEntities();
        const sortKeys = storedSortKeys(raw);
        // On the two text-keyed engines, deliberately NO fallback key.
        // Re-deriving one from the hydrated `createdAt` would re-introduce the
        // defect this method exists to fix: `new
        // Date(row.createdAt).toISOString()` always carries a fractional part,
        // and on sqlite '…:34.000' sorts AFTER the stored '…:34', so the
        // cursor would match its own row and the feed would re-read its own head
        // forever. A row the store gave no key for simply has none, and
        // `FeedService` then mints no `nextCursor` — the feed ENDS instead of
        // repeating itself. Unreachable while both engines select
        // `feed_sort_key`, and it stays honest if that ever changes shape.
        const rows = entities.slice(0, options.limit);
        if (!storedSortKey) {
            // Every other driver selects no `feed_sort_key` at all, so the key
            // is derived from the hydrated row — the portable behaviour, and
            // what keeps the feed paging there: with `sortKeys` empty,
            // `FeedService` mints `nextCursor: null` and reports
            // `hasMore: false`, silently ending the feed after one page. The
            // padding that breaks sqlite is harmless here, because the cursor
            // then binds as a typed `Date` compared as an instant.
            for (const row of rows) {
                if (!sortKeys.has(row.id)) {
                    sortKeys.set(row.id, new Date(row.createdAt).toISOString());
                }
            }
        }
        return { rows, sortKeys, hasMore: entities.length > options.limit };
    }

    /**
     * Live Feed — how many rows match, counted no further than `options.limit`
     * so a long absence costs no more than a short one.
     */
    async countFeedRows(
        options: ActivityFeedQueryOptions,
        ownershipScope: OwnershipScope,
    ): Promise<number> {
        const matching = this.repository.createQueryBuilder('activity').select('activity.id', 'id');
        this.applyFeedFilters(matching, options, ownershipScope);
        matching.limit(options.limit);

        const counted = await this.repository.manager
            .createQueryBuilder()
            .select('COUNT(*)', 'count')
            .from(`(${matching.getQuery()})`, 'matching')
            .setParameters(matching.getParameters())
            .getRawOne<{ count: string | number }>();
        return Number(counted?.count) || 0;
    }

    /**
     * Live Feed — the newest matching rows in one narrow read, for counting
     * them in memory. Reads `limit + 1` rows to answer `hasMore`.
     */
    async scanFeedRows(
        options: ActivityFeedQueryOptions,
        ownershipScope: OwnershipScope,
    ): Promise<ActivityFeedScan> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .select([
                'activity.id',
                'activity.actionType',
                'activity.status',
                'activity.actorKind',
                'activity.actorAgentId',
                'activity.actorLabel',
                'activity.createdAt',
            ]);
        this.applyFeedFilters(qb, options, ownershipScope);
        this.addFeedSortKeySelect(qb);
        qb.orderBy('activity.createdAt', 'DESC')
            .addOrderBy('activity.id', 'DESC')
            .limit(options.limit + 1);

        const { entities, raw } = await qb.getRawAndEntities();
        const sortKeys = storedSortKeys(raw);
        const rows = entities.slice(0, options.limit);
        const positionOf = (row: ActivityLog | undefined) =>
            row
                ? { createdAt: sortKeys.get(row.id) ?? toIsoText(row.createdAt), id: row.id }
                : null;
        return {
            rows,
            hasMore: entities.length > options.limit,
            newest: positionOf(rows[0]),
            oldest: positionOf(rows[rows.length - 1]),
        };
    }

    /**
     * Live Feed — where one row stands in the feed. `null` when the owner has
     * no such row in this scope, whether it exists elsewhere or not.
     */
    async findFeedPosition(
        userId: string,
        ownershipScope: OwnershipScope,
        query: ActivityFeedPositionQuery,
    ): Promise<ActivityFeedRowPosition | null> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .select(['activity.id', 'activity.createdAt'])
            .where('activity.userId = :feedUserId', { feedUserId: userId });
        const ownership = ownershipSqlPredicate('activity', ownershipScope, 'feedOwnership');
        if (ownership) {
            qb.andWhere(ownership.clause, ownership.parameters);
        }
        if ('activityId' in query) {
            qb.andWhere('activity.id = :feedActivityId', { feedActivityId: query.activityId });
        } else {
            qb.andWhere('activity.createdAt <= :feedNotAfter', { feedNotAfter: query.notAfter });
        }
        this.addFeedSortKeySelect(qb);
        qb.orderBy('activity.createdAt', 'DESC').addOrderBy('activity.id', 'DESC').limit(1);

        const { entities, raw } = await qb.getRawAndEntities();
        const [row] = entities;
        if (!row) return null;
        const createdAt = storedSortKeys(raw).get(row.id) ?? toIsoText(row.createdAt);
        return { id: row.id, createdAt, at: new Date(row.createdAt) };
    }

    /**
     * Every condition a feed read is bounded by: the owner, the request's
     * ownership scope, the history floor and the caller's filters.
     */
    private applyFeedFilters(
        qb: ActivityQueryBuilder,
        options: ActivityFeedQueryOptions,
        ownershipScope: OwnershipScope,
    ): void {
        qb.where('activity.userId = :feedUserId', { feedUserId: options.userId }).andWhere(
            'activity.createdAt >= :feedSince',
            { feedSince: options.since },
        );

        const ownership = ownershipSqlPredicate('activity', ownershipScope, 'feedOwnership');
        if (ownership) {
            qb.andWhere(ownership.clause, ownership.parameters);
        }

        const agentIds = options.agentIds ?? [];
        if (agentIds.length > 0 && options.window) {
            // An away summary counts what an agent did, never what was done to it.
            qb.andWhere('activity.actorAgentId IN (:...feedAgentIds)', {
                feedAgentIds: [...new Set(agentIds)],
            });
        } else if (agentIds.length > 0) {
            this.applyFeedAgentFilter(qb, agentIds);
        }

        if (options.kindFilter && options.kindFilter.kinds.length > 0) {
            this.applyFeedKindFilter(qb, options.kindFilter);
        }

        if (options.cursor) {
            // Both text-keyed engines compare the store's OWN key for the last
            // row of the previous page, so the predicate compares exactly what
            // `ORDER BY activity.createdAt` orders by. Postgres: a
            // microsecond-precise text key the timestamp column parses back to
            // the same instant. The sqlite family: the stored text verbatim —
            // the column holds what `datetime('now')` wrote, which has no
            // fractional second, and a JS `Date` binds as '…:12.000', which
            // sorts AFTER '…:12' and brings the cursor row back on every page.
            // Every other driver binds the typed `Date` the key came from,
            // which its own date column compares as an instant, not as text.
            const cursorCreatedAt = this.feedCursorBinding(options.cursor.createdAt);
            qb.andWhere(
                '(activity.createdAt < :feedCursorCreatedAt OR (activity.createdAt = :feedCursorCreatedAt AND activity.id < :feedCursorId))',
                { feedCursorCreatedAt: cursorCreatedAt, feedCursorId: options.cursor.id },
            );
        }

        if (options.newerThan) {
            // The id is excluded outright as well: a driver without a stored
            // text key rounds the mark down, and its own row would come back.
            qb.andWhere(
                '((activity.createdAt > :feedSeenCreatedAt OR (activity.createdAt = :feedSeenCreatedAt AND activity.id > :feedSeenId)) AND activity.id <> :feedSeenId)',
                {
                    feedSeenCreatedAt: this.feedCursorBinding(options.newerThan.createdAt),
                    feedSeenId: options.newerThan.id,
                },
            );
        }

        if (options.window) {
            const { oldest, newest } = options.window;
            qb.andWhere(
                '(activity.createdAt > :feedOldestCreatedAt OR (activity.createdAt = :feedOldestCreatedAt AND activity.id >= :feedOldestId))',
                {
                    feedOldestCreatedAt: this.feedCursorBinding(oldest.createdAt),
                    feedOldestId: oldest.id,
                },
            ).andWhere(
                '(activity.createdAt < :feedNewestCreatedAt OR (activity.createdAt = :feedNewestCreatedAt AND activity.id <= :feedNewestId) OR activity.id = :feedNewestId)',
                {
                    feedNewestCreatedAt: this.feedCursorBinding(newest.createdAt),
                    feedNewestId: newest.id,
                },
            );
        }

        if (options.exceptPersonActionTypes) {
            // Spelled out for rows without a stamp: `NOT (NULL = 'user')` is
            // NULL in SQL and would drop every one of them.
            qb.andWhere(
                '((activity.actorKind IS NOT NULL AND activity.actorKind <> :feedPersonActorKind) OR (activity.actorKind IS NULL AND (activity.actorAgentId IS NOT NULL OR activity.actionType NOT IN (:...feedExceptActionTypes))))',
                {
                    feedPersonActorKind: 'user',
                    feedExceptActionTypes:
                        options.exceptPersonActionTypes.length > 0
                            ? [...options.exceptPersonActionTypes]
                            : NO_MATCH,
                },
            );
        }
    }

    /**
     * Select the ordering timestamp of each row as the store holds it.
     * Answers whether this engine has a known stored text form at all: only
     * those two can hand the cursor the store's own key. Anything else takes
     * the portable path in full.
     */
    private addFeedSortKeySelect(qb: ActivityQueryBuilder): boolean {
        const postgres = this.isPostgres();
        const sqlite = this.isSqlite();
        // On the two text-keyed engines the key a cursor carries is the
        // store's own text for the row, never a re-rendering of it through a
        // JS `Date`. The column reference comes from the builder's own
        // identifier escaping, so a quoting style can never leak into a
        // dialect that reads it as something else: `"createdAt"` is an
        // identifier on Postgres and sqlite but a string literal on MySQL.
        const createdAtColumn = `activity.${qb.escape('createdAt')}`;
        if (postgres) {
            qb.addSelect(
                `to_char(${createdAtColumn}, 'YYYY-MM-DD"T"HH24:MI:SS.US')`,
                'feed_sort_key',
            );
        } else if (sqlite) {
            qb.addSelect(`replace(CAST(${createdAtColumn} AS TEXT), ' ', 'T')`, 'feed_sort_key');
        }
        return postgres || sqlite;
    }

    /**
     * Live Feed — entries per acting agent inside a window, busiest first.
     * Reads the indexed `actorAgentId` column only; rows that predate it are
     * read through {@link findFeedLegacyActorRows} and attributed by the
     * feed service with the same rule the feed itself uses.
     */
    async aggregateFeedActors(
        userId: string,
        ownershipScope: OwnershipScope,
        since: Date,
        /** Optional cap on groups; omitted, every acting agent is counted. */
        limit?: number,
    ): Promise<ActivityFeedActorCount[]> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .select('activity.actorAgentId', 'agentId')
            .addSelect('COUNT(*)', 'count')
            .addSelect('MAX(activity.createdAt)', 'lastActivityAt')
            .where('activity.userId = :feedUserId', { feedUserId: userId })
            .andWhere('activity.actorAgentId IS NOT NULL')
            .andWhere('activity.createdAt >= :feedSince', { feedSince: since });

        const ownership = ownershipSqlPredicate('activity', ownershipScope, 'feedOwnership');
        if (ownership) {
            qb.andWhere(ownership.clause, ownership.parameters);
        }

        qb.groupBy('activity.actorAgentId').orderBy('COUNT(*)', 'DESC');
        if (typeof limit === 'number' && Number.isFinite(limit)) {
            qb.limit(Math.max(1, Math.trunc(limit)));
        }
        const raw = await qb.getRawMany<{
            agentId: unknown;
            count: string | number;
            lastActivityAt: unknown;
        }>();

        const counts: ActivityFeedActorCount[] = [];
        for (const record of raw) {
            if (typeof record.agentId !== 'string' || record.agentId.length === 0) continue;
            counts.push({
                agentId: record.agentId,
                count: Number(record.count) || 0,
                lastActivityAt: toIsoTimestamp(record.lastActivityAt),
            });
        }
        return counts;
    }

    /**
     * Live Feed — one keyset page (by id) of the rows in a window that carry
     * no stamped actor agent yet may name one in `details`: rows written
     * before the actor columns existed. The actor roster attributes them in
     * memory so its counts agree with what the per-agent filter shows.
     *
     * Deliberately narrow, so the walk stays small and ends: a row the write
     * path stamped as a person's, an external source's or the platform's is
     * skipped, as is an unstamped row of an action a person performs, and so
     * is any row whose `details` holds no agent reference (the same
     * serialized fragments {@link applyFeedAgentFilter} matches). A row
     * the activity log service writes with an agent reference gets
     * `actorAgentId` stamped, so once the older rows leave the window there
     * is normally nothing left to read. Paged by
     * id rather than timestamp, so no row is counted twice or skipped.
     */
    async findFeedLegacyActorRows(
        userId: string,
        ownershipScope: OwnershipScope,
        query: ActivityFeedLegacyActorQuery,
    ): Promise<ActivityFeedLegacyActorRow[]> {
        const qb = this.repository
            .createQueryBuilder('activity')
            .select([
                'activity.id',
                'activity.actionType',
                'activity.actorKind',
                'activity.actorAgentId',
                'activity.details',
                'activity.createdAt',
            ])
            .where('activity.userId = :feedUserId', { feedUserId: userId })
            .andWhere('activity.actorAgentId IS NULL')
            .andWhere('activity.createdAt >= :feedSince', { feedSince: query.since })
            .andWhere(
                '((activity.actorKind IS NULL AND activity.actionType NOT IN (:...feedPersonActionTypes)) OR activity.actorKind = :feedAgentActorKind)',
                {
                    feedPersonActionTypes:
                        query.personActionTypes.length > 0
                            ? [...query.personActionTypes]
                            : NO_MATCH,
                    feedAgentActorKind: 'agent',
                },
            )
            .andWhere(
                '(activity.details LIKE :feedAgentResourceType OR activity.details LIKE :feedAgentIdKey)',
                {
                    feedAgentResourceType: '%"resourceType":"agent"%',
                    feedAgentIdKey: '%"agentId":"%',
                },
            );

        const ownership = ownershipSqlPredicate('activity', ownershipScope, 'feedOwnership');
        if (ownership) {
            qb.andWhere(ownership.clause, ownership.parameters);
        }
        if (query.afterId) {
            qb.andWhere('activity.id > :feedAfterId', { feedAfterId: query.afterId });
        }

        return qb
            .orderBy('activity.id', 'ASC')
            .limit(Math.max(1, Math.trunc(query.limit)))
            .getMany();
    }

    /**
     * Live Feed agent filter. New rows carry `actorAgentId`; rows written
     * before that column existed are matched on the agent reference their
     * writer put in `details` — the same serialized-fragment LIKE
     * {@link findAgentEvents} uses, with wildcards escaped.
     */
    private applyFeedAgentFilter(qb: ActivityQueryBuilder, agentIds: readonly string[]): void {
        const escape = (value: string) => value.replace(/[\\%_]/g, '\\$&');
        const ids = [...new Set(agentIds)];
        qb.andWhere(
            new Brackets((outer) => {
                outer
                    .where('activity.actorAgentId IN (:...feedAgentIds)', { feedAgentIds: ids })
                    .orWhere(
                        new Brackets((legacy) => {
                            legacy.where('activity.actorAgentId IS NULL').andWhere(
                                new Brackets((anyReference) => {
                                    ids.forEach((id, index) => {
                                        const resourceParam = `feedAgentResource${index}`;
                                        const referenceParam = `feedAgentReference${index}`;
                                        anyReference
                                            .orWhere(
                                                `activity.details LIKE :${resourceParam} ESCAPE '\\'`,
                                                {
                                                    [resourceParam]: `%"resourceId":"${escape(id)}"%`,
                                                },
                                            )
                                            .orWhere(
                                                `activity.details LIKE :${referenceParam} ESCAPE '\\'`,
                                                {
                                                    [referenceParam]: `%"agentId":"${escape(id)}"%`,
                                                },
                                            );
                                    });
                                }),
                            );
                        }),
                    );
            }),
        );
    }

    /**
     * Live Feed kind filter. A kind is derived from `(actionType, status)`,
     * so each requested kind becomes a predicate over those two columns,
     * built from the same sets the in-memory classifier uses. `problem` wins
     * over every other bucket, so the other four are all `NOT problem AND
     * ...`, and `work` is the complement of every explicitly-bucketed type —
     * which is how an action type nobody mapped still reaches it.
     */
    private applyFeedKindFilter(qb: ActivityQueryBuilder, filter: ActivityFeedKindFilter): void {
        const sets = filter.sets;
        const list = (values: readonly string[]) => (values.length > 0 ? [...values] : NO_MATCH);
        const problem =
            '(activity.status IN (:...feedProblemStatuses) OR activity.actionType IN (:...feedProblemTypes))';
        const notProblem = `NOT ${problem}`;
        const deliveredWhenCompleted =
            '(activity.actionType IN (:...feedDeliveryWhenCompletedTypes) AND activity.status = :feedCompletedStatus)';
        const runningWhenNotCompleted =
            '(activity.actionType IN (:...feedDeliveryWhenCompletedTypes) AND activity.status <> :feedCompletedStatus)';
        const branches: string[] = [];
        for (const kind of new Set(filter.kinds)) {
            switch (kind) {
                case 'problem':
                    branches.push(problem);
                    break;
                case 'decision':
                    branches.push(
                        `(${notProblem} AND activity.actionType IN (:...feedDecisionTypes))`,
                    );
                    break;
                case 'system':
                    branches.push(
                        `(${notProblem} AND activity.actionType IN (:...feedSystemTypes))`,
                    );
                    break;
                case 'delivery':
                    branches.push(
                        `(${notProblem} AND (activity.actionType IN (:...feedDeliveryTypes) OR ${deliveredWhenCompleted}))`,
                    );
                    break;
                case 'work':
                    branches.push(
                        `(${notProblem} AND (activity.actionType NOT IN (:...feedNonWorkTypes) OR ${runningWhenNotCompleted}))`,
                    );
                    break;
                default:
                    break;
            }
        }
        if (branches.length === 0) return;
        qb.andWhere(`(${branches.join(' OR ')})`, {
            feedProblemStatuses: list(sets.problemStatuses),
            feedProblemTypes: list(sets.problemActionTypes),
            feedDecisionTypes: list(sets.decisionActionTypes),
            feedSystemTypes: list(sets.systemActionTypes),
            feedDeliveryTypes: list(sets.deliveryActionTypes),
            feedDeliveryWhenCompletedTypes: list(sets.deliveryWhenCompletedActionTypes),
            feedNonWorkTypes: list([
                ...sets.problemActionTypes,
                ...sets.decisionActionTypes,
                ...sets.systemActionTypes,
                ...sets.deliveryActionTypes,
                ...sets.deliveryWhenCompletedActionTypes,
            ]),
            feedCompletedStatus: 'completed',
        });
    }

    /**
     * The value the feed's keyset predicate compares against, in whatever form
     * the driver's own ordering understands: Postgres' microsecond text, the
     * sqlite family's stored text, or — for any other driver — the typed
     * `Date` the key was minted from, which is what this repository bound
     * before either text form existed.
     */
    private feedCursorBinding(createdAt: string): string | Date {
        if (this.isPostgres()) return createdAt;
        if (this.isSqlite()) return toSqliteStoredTimestamp(createdAt);
        return new Date(createdAt);
    }

    private driverType(): string {
        return String(this.repository.manager?.connection?.options?.type ?? '');
    }

    private isPostgres(): boolean {
        return this.driverType() === 'postgres';
    }

    /**
     * The sqlite family — every `DatabaseType` whose `datetime` column holds
     * the text `datetime('now')` wrote (`better-sqlite3`, `sqlite`,
     * `sqlite3`). Asked apart from "not Postgres" on purpose: `DatabaseType`
     * also admits `mysql` and `mariadb`, which share neither that stored text
     * form nor sqlite's identifier quoting, so "not Postgres" is not the same
     * question as "sqlite".
     */
    private isSqlite(): boolean {
        return this.driverType().includes('sqlite');
    }

    async countByStatus(userId: string, status: ActivityStatus): Promise<number> {
        return this.repository.count({
            where: { userId, status },
        });
    }

    async countByStatuses(userId: string): Promise<Record<ActivityStatus, number>> {
        const rows = await this.repository
            .createQueryBuilder('activity')
            .select('activity.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .where('activity.userId = :userId', { userId })
            .groupBy('activity.status')
            .getRawMany<{ status: ActivityStatus; count: string }>();

        let counts = {
            pending: 0,
            in_progress: 0,
            completed: 0,
            failed: 0,
            cancelled: 0,
        } as Record<ActivityStatus, number>;

        for (const row of rows) {
            counts[row.status] = Number(row.count) || 0;
        }

        return counts;
    }
}

/** The store's own ordering text per row id, for the rows that carry a usable one. */
function storedSortKeys(raw: unknown[]): Map<string, string> {
    const sortKeys = new Map<string, string>();
    for (const record of raw as Array<Record<string, unknown>>) {
        const id = record.activity_id;
        const key = record.feed_sort_key;
        if (typeof id === 'string' && typeof key === 'string' && FEED_SORT_KEY.test(key)) {
            sortKeys.set(id, key);
        }
    }
    return sortKeys;
}

function toIsoText(value: Date): string {
    return new Date(value).toISOString();
}

/**
 * Normalise a raw aggregate timestamp to ISO: Postgres drivers hand back a
 * `Date`, better-sqlite3 a `YYYY-MM-DD HH:MM:SS.SSS` string stored in UTC.
 */
function toIsoTimestamp(value: unknown): string | null {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value === 'string' && value.length > 0) {
        const hasZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(value);
        const parsed = new Date(hasZone ? value : `${value.replace(' ', 'T')}Z`);
        return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    }
    return null;
}
