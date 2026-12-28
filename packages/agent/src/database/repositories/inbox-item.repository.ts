import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    Brackets,
    type EntityManager,
    In,
    IsNull,
    Repository,
    type SelectQueryBuilder,
} from 'typeorm';
import {
    INBOX_DECISION_KINDS,
    INBOX_DECISION_MAX_LIMIT,
    INBOX_DECISION_PAGE_SIZE,
    INBOX_DECISION_UNSCORED_RANK,
    INBOX_MAX_BODY_CHARS,
    INBOX_MAX_REPLY_CHARS,
    INBOX_MAX_TITLE_CHARS,
    normalizeInboxOptions,
    normalizeInboxSourceMeta,
    type InboxAnswerEffect,
    type InboxArchivedReason,
    type InboxItemKind,
    type InboxItemOption,
    type InboxItemSourceMeta,
    type InboxItemSourceType,
    type InboxItemStatus,
    type InboxWithdrawnAnswer,
} from '@ever-works/contracts';
import { InboxItem } from '../../entities/inbox-item.entity';
import { AgentRun } from '../../entities/agent-run.entity';
import { Task } from '../../entities/task.entity';
import { AgentEscalation } from '../../entities/agent-escalation.entity';
import { AgentActionProposal } from '../../entities/agent-action-proposal.entity';
import { Agent } from '../../entities/agent.entity';
import {
    buildCaseInsensitiveLikeClause,
    prepareCaseInsensitiveContainsPattern,
} from '../utils/db.utils';
import {
    OPEN_TASK_DECISION_ALIAS,
    OPEN_TASK_DECISION_TASK_ID,
    withOpenTaskDecisions,
} from './open-task-decisions.query';

export interface CreateInboxItemInput {
    userId: string;
    kind: InboxItemKind;
    title: string;
    body: string;
    sourceType: InboxItemSourceType;
    options?: InboxItemOption[] | unknown | null;
    /** Fleet provenance of a `fleet-run` question (slice Q); normalized before the write. */
    sourceMeta?: InboxItemSourceMeta | null;
    agentId?: string | null;
    agentRunId?: string | null;
    taskId?: string | null;
    workId?: string | null;
    escalationId?: string | null;
    proposalId?: string | null;
    organizationId?: string | null;
    tenantId?: string | null;
}

export interface ListInboxItemsOptions {
    /** `undefined` = active view (open + answered, i.e. everything not archived). */
    status?: InboxItemStatus;
    /** Only items linked to this Task (the Task page's open-question lookup, slice Q). */
    taskId?: string;
    /** Only items from this producer — e.g. `fleet-run` for the Inbox's fleet filter (slice AU). */
    sourceType?: InboxItemSourceType;
    /**
     * Works-security (run-token scope) — only items of this Organization;
     * `null` = only items with no Organization (the owner's personal scope).
     * `undefined` (the default) = every Organization, exactly as before. Set
     * for an Organization-pinned fleet-run token so a run in one Organization
     * cannot read the owner's Inbox in another.
     */
    organizationId?: string | null;
    limit?: number;
    offset?: number;
}

/** Organization pin for the owner-scoped single-item and count reads. */
export interface InboxOrganizationPin {
    /** See {@link ListInboxItemsOptions.organizationId}. */
    organizationId?: string | null;
}

/** What narrows the decision view, whichever tab or action reads it. */
export interface InboxDecisionFilterOptions {
    /** One decision kind; omitted = all three. A non-decision kind matches nothing. */
    kind?: InboxItemKind;
    agentId?: string;
    /** The item's own Task link, or the linked run's Task. */
    taskId?: string;
    /** The Mission the linked Task was raised under. */
    missionId?: string;
    /** Case-insensitive contains-match over the title and the body. */
    search?: string;
    /**
     * Only decisions raised at or before this instant. Home reads the exact
     * count of decisions waiting past its overdue threshold through it.
     */
    createdAtOrBefore?: Date;
}

/** Filters of the decision view of the Inbox (My Decisions). */
export interface ListInboxDecisionsOptions extends InboxDecisionFilterOptions {
    /** Only this decision, wherever it ranks in the queue. */
    id?: string;
    /** Defaults to `open` — the queue. `answered` and `archived` are its other two tabs. */
    status?: InboxItemStatus;
    /** Clamped to 1..{@link INBOX_DECISION_MAX_LIMIT}; defaults to {@link INBOX_DECISION_PAGE_SIZE}. */
    limit?: number;
    /** Rows to skip — counted from {@link after} when both are given. */
    offset?: number;
    /**
     * Keyset position: return only the rows ranked after this one. Unlike
     * `offset`, it does not drift when rows ahead of it leave or join the
     * live queue between two reads.
     */
    after?: InboxDecisionPageAfter;
}

/**
 * Where the previous page of the decision view ended: its last row, as the
 * caller read it (`decodeInboxDecisionCursor` builds this from the cursor).
 */
export interface InboxDecisionPageAfter {
    /** Id of the last row of the previous page. */
    id: string;
    /** Open tab: that row's blocking rank when it was read (1 = blocking). */
    blockingRank: number;
    /** Open tab: that row's confidence rank when it was read. */
    confidenceRank: number;
    /**
     * That row's sort timestamp to the millisecond — used ONLY when the row
     * itself no longer exists (or lost the timestamp), with a comparison
     * widened so the fallback can repeat a row but never skip one.
     */
    sortAt: Date;
}

/**
 * One decision-view row: the Inbox item plus the few facts the queue reads
 * from the records it links to. Raw, driver-shaped values are normalised
 * here so the service maps plain values.
 */
export interface InboxDecisionRow {
    item: InboxItem;
    /** 1 when work is stopped behind the decision (the ranking's first key), else 0. */
    blockingRank: number;
    /** Escalation confidence, or the unscored rank (the ranking's second key). */
    confidenceRank: number;
    runStatus: string | null;
    runParked: boolean;
    taskId: string | null;
    taskTitle: string | null;
    taskStatus: string | null;
    missionId: string | null;
    reasonCode: string | null;
    confidence: number | null;
    confidenceSource: string | null;
    attempted: unknown;
    actionType: string | null;
    riskFlags: unknown;
    agentName: string | null;
}

export interface InboxDecisionCountsRow {
    open: number;
    blocking: number;
    lastRaisedAt: Date | null;
}

/** What waits for one user on one Task: how many open decisions, and the one that waits longest. */
export interface OpenTaskDecisions {
    count: number;
    firstId: string;
}

/**
 * The one definition of "work is stopped behind this decision": the linked
 * run is parked waiting for the human, or the linked Task is `blocked`.
 * Used by the ranking AND the header count so the two can never disagree.
 *
 * An integration item (integration inbox push) never blocks: its answer
 * routes nowhere, so a Task it merely names (`related.taskId`) stays blocked
 * whatever the member answers (`toInboxDecisionDto` applies the same rule).
 */
const DECISION_BLOCKING_SQL =
    "(run.awaitingInput = :decisionParked OR (task.status = :decisionBlocked AND item.origin != 'integration'))";

/** The ranking's first key as a value: 1 = blocking. Repeated verbatim in the keyset predicate. */
const DECISION_BLOCKING_RANK_SQL = `CASE WHEN ${DECISION_BLOCKING_SQL} THEN 1 ELSE 0 END`;

/** The ranking's second key as a value: the escalation confidence, unscored = the neutral rank. */
const DECISION_CONFIDENCE_RANK_SQL = 'COALESCE(esc.confidence, :unscoredRank)';

/** One millisecond — the width of the widened fallback comparison. */
const ONE_MS = 1;

/**
 * Inbox (operator message center) — the store.
 *
 * Owner scoping lives HERE, not in callers: every read and every write
 * other than `create` takes the owner's `userId` and applies it in the
 * WHERE clause, so a controller that forgets its own guard still cannot
 * touch a foreign row (foreign and missing are the same `null`/`false`).
 *
 * Producer idempotency is per LINK, not per free-form key: an
 * escalation or proposal mirrors into at most one item
 * (`findByEscalationId` / `findByProposalId` pre-checks in
 * `InboxService`), because the upstream stores are themselves
 * idempotent and re-notifying an existing card would just stack
 * duplicates.
 */
@Injectable()
export class InboxItemRepository {
    private readonly logger = new Logger(InboxItemRepository.name);

    constructor(
        @InjectRepository(InboxItem)
        private readonly repository: Repository<InboxItem>,
    ) {}

    async create(input: CreateInboxItemInput): Promise<InboxItem> {
        const row = this.repository.create({
            userId: input.userId,
            kind: input.kind,
            title: (input.title ?? '').trim().slice(0, INBOX_MAX_TITLE_CHARS),
            body: (input.body ?? '').slice(0, INBOX_MAX_BODY_CHARS),
            options: normalizeInboxOptions(input.options),
            sourceType: input.sourceType,
            agentId: input.agentId ?? null,
            agentRunId: input.agentRunId ?? null,
            taskId: input.taskId ?? null,
            workId: input.workId ?? null,
            escalationId: input.escalationId ?? null,
            proposalId: input.proposalId ?? null,
            status: 'open' as InboxItemStatus,
            unread: true,
            ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
            ...(input.tenantId !== undefined ? { tenantId: input.tenantId } : {}),
            ...(input.sourceMeta !== undefined
                ? { sourceMeta: normalizeInboxSourceMeta(input.sourceMeta) }
                : {}),
        });
        return this.repository.save(row);
    }

    /** Producer dedup: the item already mirroring this escalation, if any. */
    async findByEscalationId(escalationId: string): Promise<InboxItem | null> {
        return this.repository.findOne({ where: { escalationId } });
    }

    /** Producer dedup: the item already mirroring this proposal, if any. */
    async findByProposalId(proposalId: string): Promise<InboxItem | null> {
        return this.repository.findOne({ where: { proposalId } });
    }

    /**
     * Producer dedup (slice Q): the OPEN question already filed for this
     * run, if any. A fleet completion event can be replayed and a node can
     * report the same job twice; one parked run gets one question.
     */
    async findOpenQuestionByRunId(agentRunId: string): Promise<InboxItem | null> {
        return this.repository.findOne({
            where: {
                agentRunId,
                kind: 'question' as InboxItemKind,
                status: 'open' as InboxItemStatus,
            },
        });
    }

    /**
     * FL-05 producer dedup: the item already filed for this session
     * attention key, if any (open or not — one edge, one item). The key lives
     * in `sourceMeta` (text JSON), so the user's `fleet-session` items are
     * read — newest first, bounded — and matched here; a session asks a
     * handful of things a day, never thousands.
     */
    async findByFleetSessionAttentionKey(
        userId: string,
        attentionKey: string,
    ): Promise<InboxItem | null> {
        const rows = await this.repository.find({
            where: { userId, sourceType: 'fleet-session' as InboxItemSourceType },
            order: { createdAt: 'DESC' },
            take: 200,
        });
        return rows.find((row) => row.sourceMeta?.attentionKey === attentionKey) ?? null;
    }

    /**
     * One user's inbox, newest first. No `status` = the ACTIVE view
     * (everything not archived) — that is what the message list renders;
     * `archived` is its own tab.
     */
    async listForUser(
        userId: string,
        options: ListInboxItemsOptions = {},
    ): Promise<{ rows: InboxItem[]; total: number }> {
        const qb = this.repository
            .createQueryBuilder('item')
            .where('item.userId = :userId', { userId });
        if (options.status) {
            qb.andWhere('item.status = :status', { status: options.status });
        } else {
            qb.andWhere('item.status != :archived', { archived: 'archived' });
        }
        // Owner predicate first, Task filter second: the Task page asks
        // "is there an open question for THIS Task" and must never see
        // another owner's item through a guessed Task id.
        if (options.taskId) {
            qb.andWhere('item.taskId = :taskId', { taskId: options.taskId });
        }
        // Self-build slice AU — the Inbox's "From your fleet" filter. After
        // the owner predicate like every other filter here.
        if (options.sourceType) {
            qb.andWhere('item.sourceType = :sourceType', { sourceType: options.sourceType });
        }
        applyOrganizationPin(qb, options.organizationId);
        const [rows, total] = await qb
            .orderBy('item.createdAt', 'DESC')
            .skip(Math.max(0, options.offset ?? 0))
            .take(Math.max(1, Math.min(100, options.limit ?? 50)))
            .getManyAndCount();
        return { rows, total };
    }

    /**
     * My Decisions — one user's decision items (questions, approvals,
     * escalations), with the facts the queue ranks and filters on read
     * from the records each item already links to.
     *
     * One page query plus one count, however long the page: every join is
     * at most one row per item (a run, a Task, an escalation, a proposal,
     * an Agent — each by primary key), and every join repeats the owner
     * predicate so a stale or foreign link reads as absent rather than
     * leaking another owner's Task title or run state.
     *
     * The open queue is ranked: blocking first, then escalation confidence
     * (an unscored item ranks at {@link INBOX_DECISION_UNSCORED_RANK}),
     * then OLDEST first — among equals the decision that has waited
     * longest goes to the top. The answered and archived tabs read newest
     * first, like the rest of the Inbox.
     *
     * `hasMore` says whether any row ranks after this page, so a caller
     * paging with `after` (the last row it holds) knows when to stop
     * without comparing a count that the live queue keeps changing.
     */
    async listDecisionsForUser(
        userId: string,
        options: ListInboxDecisionsOptions = {},
    ): Promise<{ rows: InboxDecisionRow[]; total: number; hasMore: boolean }> {
        const status = options.status ?? ('open' as InboxItemStatus);
        const limit = Math.max(
            1,
            Math.min(INBOX_DECISION_MAX_LIMIT, options.limit ?? INBOX_DECISION_PAGE_SIZE),
        );
        const offset = Math.max(0, options.offset ?? 0);
        if (isNonDecisionKind(options.kind)) {
            // A notice is not a decision: an explicit non-decision kind
            // matches nothing rather than silently widening to all three.
            return { rows: [], total: 0, hasMore: false };
        }

        const qb = this.filteredDecisionQuery(userId, status, options);
        if (options.id) {
            qb.andWhere('item.id = :decisionId', { decisionId: options.id });
        }

        qb.setParameter('unscoredRank', INBOX_DECISION_UNSCORED_RANK);

        // `total` is every row matching the filters — the cursor narrows
        // the page, never the count.
        const total = await qb.clone().getCount();

        if (options.after) {
            this.applyDecisionKeyset(qb, status, options.after);
        }

        qb.addSelect('run.status', 'decision_run_status')
            .addSelect('run.awaitingInput', 'decision_run_parked')
            .addSelect('task.id', 'decision_task_id')
            .addSelect('task.title', 'decision_task_title')
            .addSelect('task.status', 'decision_task_status')
            .addSelect('task.missionId', 'decision_mission_id')
            .addSelect('esc.reasonCode', 'decision_reason_code')
            .addSelect('esc.confidence', 'decision_confidence')
            .addSelect('esc.confidenceSource', 'decision_confidence_source')
            .addSelect('esc.attempted', 'decision_attempted')
            .addSelect('proposal.actionType', 'decision_action_type')
            .addSelect('proposal.riskFlags', 'decision_risk_flags')
            .addSelect('agent.name', 'decision_agent_name')
            // Read on every tab: the cursor of the next page carries them.
            .addSelect(DECISION_BLOCKING_RANK_SQL, 'decision_blocking_rank')
            .addSelect(DECISION_CONFIDENCE_RANK_SQL, 'decision_confidence_rank');

        if (status === 'open') {
            qb.orderBy('decision_blocking_rank', 'DESC')
                .addOrderBy('decision_confidence_rank', 'DESC')
                .addOrderBy('item.createdAt', 'ASC');
        } else if (status === 'answered') {
            qb.orderBy('item.answeredAt', 'DESC').addOrderBy('item.createdAt', 'DESC');
        } else {
            qb.orderBy('item.updatedAt', 'DESC');
        }
        // Stable paging across equal ranks.
        qb.addOrderBy('item.id', 'ASC');

        // `offset`/`limit` (SQL) rather than `skip`/`take`: every join is
        // one-to-one, so there is nothing for TypeORM's two-query
        // pagination to de-duplicate, and it cannot order by a select alias.
        // One row past the page answers "is there more?" without a count.
        const { entities, raw } = await qb
            .offset(offset)
            .limit(limit + 1)
            .getRawAndEntities();
        const hasMore = entities.length > limit;
        const rawById = new Map<string, Record<string, unknown>>();
        for (const record of raw as Array<Record<string, unknown>>) {
            const id = record.item_id;
            if (typeof id === 'string' && !rawById.has(id)) rawById.set(id, record);
        }

        const rows = entities.slice(0, limit).map((item) => {
            const record = rawById.get(item.id) ?? {};
            return {
                item,
                blockingRank: asNumber(record.decision_blocking_rank) === 1 ? 1 : 0,
                confidenceRank:
                    asNumber(record.decision_confidence_rank) ?? INBOX_DECISION_UNSCORED_RANK,
                runStatus: asString(record.decision_run_status),
                runParked: asBoolean(record.decision_run_parked),
                taskId: asString(record.decision_task_id),
                taskTitle: asString(record.decision_task_title),
                taskStatus: asString(record.decision_task_status),
                missionId: asString(record.decision_mission_id),
                reasonCode: asString(record.decision_reason_code),
                confidence: asNumber(record.decision_confidence),
                confidenceSource: asString(record.decision_confidence_source),
                attempted: asJson(record.decision_attempted),
                actionType: asString(record.decision_action_type),
                riskFlags: asJson(record.decision_risk_flags),
                agentName: asString(record.decision_agent_name),
            };
        });
        return { rows, total, hasMore };
    }

    /**
     * Keyset predicate of the decision view: only the rows ranked strictly
     * after `after` in the tab's order (see {@link listDecisionsForUser}).
     *
     * An `offset` into a live, re-ranked queue drifts — a decision answered
     * elsewhere shifts every later row forward and the next page skips one.
     * A position does not: rows leaving or joining the queue ahead of it
     * move nothing after it.
     *
     *   open     (blocking DESC, confidence DESC, createdAt ASC, id ASC)
     *   answered (answeredAt DESC, createdAt DESC, id ASC)
     *   archived (updatedAt DESC, id ASC)
     *
     * The ranks come from the cursor as the caller read them: a row whose
     * rank changed since then must not drag the position with it. The
     * timestamps are read from the cursor row ITSELF, in SQL, so they
     * compare at the database's own precision (Postgres keeps microseconds;
     * a JavaScript Date would round them away and skip same-millisecond
     * rows). They only move forward (`createdAt` never changes, the other
     * two are re-stamped to "now"), which can at worst repeat rows the
     * caller already holds, never skip one. When the cursor row is gone,
     * or lost its timestamp (an answer reopened), the carried millisecond
     * stands in with a comparison widened by that millisecond — again
     * repeat-not-skip. Callers de-duplicate by id.
     */
    private applyDecisionKeyset(
        qb: SelectQueryBuilder<InboxItem>,
        status: InboxItemStatus,
        after: InboxDecisionPageAfter,
    ): void {
        const cursorValue = (column: 'createdAt' | 'answeredAt' | 'updatedAt'): string =>
            qb
                .subQuery()
                .select(`decision_cursor.${column}`)
                .from(InboxItem, 'decision_cursor')
                .where('decision_cursor.id = :decisionCursorId')
                .andWhere('decision_cursor.userId = :userId')
                .getQuery();

        qb.setParameters({
            decisionCursorId: after.id,
            decisionCursorBlocking: after.blockingRank,
            decisionCursorConfidence: after.confidenceRank,
            // Fallbacks (cursor row gone): widened by one millisecond.
            decisionCursorFrom: after.sortAt,
            decisionCursorBefore: new Date(after.sortAt.getTime() + ONE_MS),
        });

        if (status === 'open') {
            const created = cursorValue('createdAt');
            qb.andWhere(
                new Brackets((keyset) => {
                    keyset
                        .where(`${DECISION_BLOCKING_RANK_SQL} < :decisionCursorBlocking`)
                        .orWhere(
                            `(${DECISION_BLOCKING_RANK_SQL} = :decisionCursorBlocking AND ${DECISION_CONFIDENCE_RANK_SQL} < :decisionCursorConfidence)`,
                        )
                        .orWhere(
                            `(${DECISION_BLOCKING_RANK_SQL} = :decisionCursorBlocking AND ${DECISION_CONFIDENCE_RANK_SQL} = :decisionCursorConfidence AND (` +
                                `(${created} IS NOT NULL AND (item.createdAt > ${created} OR (item.createdAt = ${created} AND item.id > :decisionCursorId)))` +
                                ` OR (${created} IS NULL AND item.createdAt >= :decisionCursorFrom)))`,
                        );
                }),
            );
            return;
        }

        if (status === 'answered') {
            // Answered rows always carry `answeredAt` (the claim stamps it,
            // a reopen clears it together with the status).
            const answered = cursorValue('answeredAt');
            const created = cursorValue('createdAt');
            qb.andWhere(
                new Brackets((keyset) => {
                    keyset
                        .where(
                            `(${answered} IS NOT NULL AND (item.answeredAt < ${answered} OR (item.answeredAt = ${answered} AND (item.createdAt < ${created} OR (item.createdAt = ${created} AND item.id > :decisionCursorId)))))`,
                        )
                        .orWhere(
                            `(${answered} IS NULL AND item.answeredAt < :decisionCursorBefore)`,
                        );
                }),
            );
            return;
        }

        const updated = cursorValue('updatedAt');
        qb.andWhere(
            new Brackets((keyset) => {
                keyset
                    .where(
                        `(${updated} IS NOT NULL AND (item.updatedAt < ${updated} OR (item.updatedAt = ${updated} AND item.id > :decisionCursorId)))`,
                    )
                    .orWhere(`(${updated} IS NULL AND item.updatedAt < :decisionCursorBefore)`);
            }),
        );
    }

    /**
     * My Decisions header + sidebar badge: open decisions, how many of
     * them have work stopped behind them (same predicate as the ranking),
     * and when the latest decision of any status was raised — which is
     * what separates "quiet lately" from "never had one".
     */
    async countDecisionsForUser(userId: string): Promise<InboxDecisionCountsRow> {
        const raw = await this.decisionQuery(userId)
            .select('COUNT(item.id)', 'open')
            .addSelect(`SUM(CASE WHEN ${DECISION_BLOCKING_SQL} THEN 1 ELSE 0 END)`, 'blocking')
            .andWhere('item.status = :status', { status: 'open' })
            .andWhere('item.kind IN (:...decisionKinds)', {
                decisionKinds: [...INBOX_DECISION_KINDS],
            })
            .getRawOne<{ open: unknown; blocking: unknown }>();

        const latest = await this.repository.findOne({
            where: { userId, kind: In([...INBOX_DECISION_KINDS]) },
            order: { createdAt: 'DESC' },
            select: { id: true, createdAt: true },
        });

        return {
            open: asNumber(raw?.open) ?? 0,
            blocking: asNumber(raw?.blocking) ?? 0,
            lastRaisedAt: latest?.createdAt ?? null,
        };
    }

    /**
     * Task board: the open decisions of these Tasks, in ONE read however many cards the page
     * holds. A Task with none has no entry. The oldest comes first, so `firstId` is the
     * decision that has waited longest.
     */
    async findOpenDecisionsByTask(
        userId: string,
        taskIds: readonly string[],
    ): Promise<Map<string, OpenTaskDecisions>> {
        const byTask = new Map<string, OpenTaskDecisions>();
        if (taskIds.length === 0) return byTask;
        const query = this.repository.createQueryBuilder(OPEN_TASK_DECISION_ALIAS);
        const rows = await withOpenTaskDecisions(query, userId)
            .select('openDecision.id', 'decisionId')
            .addSelect(OPEN_TASK_DECISION_TASK_ID, 'taskId')
            .andWhere(`${OPEN_TASK_DECISION_TASK_ID} IN (:...boardTaskIds)`, {
                boardTaskIds: [...taskIds],
            })
            .orderBy('openDecision.createdAt', 'ASC')
            .addOrderBy('openDecision.id', 'ASC')
            .getRawMany<{ decisionId: string; taskId: string }>();
        for (const row of rows) {
            const known = byTask.get(row.taskId);
            if (known) {
                known.count += 1;
                continue;
            }
            byTask.set(row.taskId, { count: 1, firstId: row.decisionId });
        }
        return byTask;
    }

    /**
     * Record the first time a human opened an item. Owner-scoped and
     * guarded on `firstViewedAt IS NULL`, so a second open never moves it.
     * Returns whether this call was the one that stamped it.
     */
    async stampFirstViewed(id: string, userId: string, at: Date = new Date()): Promise<boolean> {
        const result = await this.repository.update(
            { id, userId, firstViewedAt: IsNull() },
            { firstViewedAt: at },
        );
        return (result.affected ?? 0) > 0;
    }

    /**
     * The owner-scoped base of both decision reads: the item plus its
     * one-to-one links, each join repeating the owner predicate.
     */
    private decisionQuery(userId: string): SelectQueryBuilder<InboxItem> {
        return this.repository
            .createQueryBuilder('item')
            .leftJoin(AgentRun, 'run', 'run.id = item.agentRunId AND run.userId = item.userId')
            .leftJoin(
                Task,
                'task',
                'task.id = COALESCE(item.taskId, run.taskId) AND task.userId = item.userId',
            )
            .leftJoin(
                AgentEscalation,
                'esc',
                'esc.id = item.escalationId AND esc.userId = item.userId',
            )
            .leftJoin(
                AgentActionProposal,
                'proposal',
                'proposal.id = item.proposalId AND proposal.userId = item.userId',
            )
            .leftJoin(Agent, 'agent', 'agent.id = item.agentId AND agent.userId = item.userId')
            .where('item.userId = :userId', { userId })
            .setParameter('decisionParked', true)
            .setParameter('decisionBlocked', 'blocked');
    }

    /** {@link decisionQuery} narrowed to one tab and the caller's filters. */
    private filteredDecisionQuery(
        userId: string,
        status: InboxItemStatus,
        options: InboxDecisionFilterOptions,
    ): SelectQueryBuilder<InboxItem> {
        const qb = this.decisionQuery(userId)
            .andWhere('item.status = :status', { status })
            .andWhere('item.kind IN (:...decisionKinds)', {
                decisionKinds: options.kind ? [options.kind] : [...INBOX_DECISION_KINDS],
            });
        if (options.agentId) {
            qb.andWhere('item.agentId = :agentId', { agentId: options.agentId });
        }
        if (options.taskId) {
            qb.andWhere('COALESCE(item.taskId, run.taskId) = :taskId', {
                taskId: options.taskId,
            });
        }
        if (options.missionId) {
            qb.andWhere('task.missionId = :missionId', { missionId: options.missionId });
        }
        if (options.createdAtOrBefore) {
            qb.andWhere('item.createdAt <= :createdAtOrBefore', {
                createdAtOrBefore: options.createdAtOrBefore,
            });
        }
        const searchPattern = prepareCaseInsensitiveContainsPattern(options.search);
        if (searchPattern) {
            qb.andWhere(
                new Brackets((sub) => {
                    sub.where(buildCaseInsensitiveLikeClause('item.title', 'decisionSearch'), {
                        decisionSearch: searchPattern,
                    }).orWhere(buildCaseInsensitiveLikeClause('item.body', 'decisionSearch'), {
                        decisionSearch: searchPattern,
                    });
                }),
            );
        }
        return qb;
    }

    /**
     * "Archive all", before the owner confirms: how many open decisions match
     * the filters, and the ids of the OLDEST `limit` of them (the queue's own
     * order would put the most pressing ones aside first).
     */
    async findOldestOpenDecisionIds(
        userId: string,
        filters: InboxDecisionFilterOptions,
        limit: number,
    ): Promise<{ total: number; ids: string[] }> {
        if (isNonDecisionKind(filters.kind)) return { total: 0, ids: [] };
        const qb = this.filteredDecisionQuery(userId, 'open', filters);
        const total = await qb.clone().getCount();
        const rows = await qb
            .select('item.id', 'id')
            .orderBy('item.createdAt', 'ASC')
            .addOrderBy('item.id', 'ASC')
            .limit(limit)
            .getRawMany<{ id: string }>();
        return { total, ids: rows.map((row) => row.id) };
    }

    /**
     * Put aside those of `ids` that are still OPEN decisions of this owner.
     * Returns them as they were before the write; an id that is missing,
     * foreign, answered or already archived is simply not in the answer.
     */
    async archiveOpenDecisions(userId: string, ids: string[]): Promise<InboxItem[]> {
        if (ids.length === 0) return [];
        const open = await this.repository.find({
            where: {
                id: In(ids),
                userId,
                status: 'open' as InboxItemStatus,
                kind: In([...INBOX_DECISION_KINDS]),
            },
        });
        return this.claimOpenAsArchived(open, 'bulk');
    }

    /**
     * Put aside the open decisions whose work is gone: the linked run was
     * cancelled AND the Task (the item's own link, or the run's) was deleted.
     * One of the two is not enough: a deleted Task with a run that still
     * waits, or a cancelled run of a Task that still exists, keeps its
     * decision, and so does a decision that never belonged to a Task.
     *
     * The Task join is NOT owner-scoped, unlike {@link decisionQuery}: here an
     * absent row means "deleted", and another owner's Task is not deleted.
     * A row that was put aside once before is left alone (`archivedReason`).
     */
    async archiveSourceGoneDecisions(limit: number): Promise<InboxItem[]> {
        const orphans = await this.repository
            .createQueryBuilder('item')
            .innerJoin(AgentRun, 'run', 'run.id = item.agentRunId AND run.userId = item.userId')
            .leftJoin(Task, 'task', 'task.id = COALESCE(item.taskId, run.taskId)')
            .where('item.status = :open', { open: 'open' })
            .andWhere('item.kind IN (:...decisionKinds)', {
                decisionKinds: [...INBOX_DECISION_KINDS],
            })
            .andWhere('item.archivedReason IS NULL')
            .andWhere('run.status = :cancelled', { cancelled: 'cancelled' })
            .andWhere('COALESCE(item.taskId, run.taskId) IS NOT NULL')
            .andWhere('task.id IS NULL')
            .orderBy('item.createdAt', 'ASC')
            .addOrderBy('item.id', 'ASC')
            .limit(limit)
            .getMany();
        return this.claimOpenAsArchived(orphans, 'source-gone');
    }

    /**
     * One bulk update, guarded on `status = 'open'`: a decision answered
     * between the read and the write keeps its answer. The re-read tells which
     * rows the write really took (not every database reports them).
     */
    private async claimOpenAsArchived(
        rows: InboxItem[],
        reason: InboxArchivedReason,
    ): Promise<InboxItem[]> {
        if (rows.length === 0) return [];
        const ids = rows.map((row) => row.id);
        await this.repository
            .createQueryBuilder()
            .update(InboxItem)
            .set({ status: 'archived' as InboxItemStatus, archivedReason: reason })
            .where('id IN (:...ids)', { ids })
            .andWhere('status = :open', { open: 'open' })
            .execute();
        const archived = await this.repository.find({
            where: { id: In(ids), status: 'archived' as InboxItemStatus },
            select: { id: true },
        });
        const archivedIds = new Set(archived.map((row) => row.id));
        return rows.filter((row) => archivedIds.has(row.id));
    }

    /** Unread badge count — unread AND not archived. */
    async countUnreadForUser(userId: string, pin: InboxOrganizationPin = {}): Promise<number> {
        const qb = this.repository
            .createQueryBuilder('item')
            .where('item.userId = :userId', { userId })
            .andWhere('item.unread = :unread', { unread: true })
            .andWhere('item.status != :archived', { archived: 'archived' });
        applyOrganizationPin(qb, pin.organizationId);
        return qb.getCount();
    }

    /**
     * One item, owner-scoped. `null` for foreign AND missing ids — and, with
     * an Organization pin, for an item of another Organization (the same
     * answer, so a pinned caller learns nothing about the rest of the Inbox).
     */
    async findOwned(
        id: string,
        userId: string,
        pin: InboxOrganizationPin = {},
    ): Promise<InboxItem | null> {
        if (pin.organizationId === undefined) {
            return this.repository.findOne({ where: { id, userId } });
        }
        return this.repository.findOne({
            where: { id, userId, organizationId: pin.organizationId ?? IsNull() },
        });
    }

    /** Flip the read state. Owner-scoped; returns whether a row changed. */
    async setUnread(id: string, userId: string, unread: boolean): Promise<boolean> {
        const result = await this.repository.update({ id, userId }, { unread });
        return (result.affected ?? 0) > 0;
    }

    /**
     * Archive / unarchive. Unarchive restores the pre-archive state,
     * derived from `answeredAt` (answered items come back `answered`,
     * everything else `open`) — one boolean of history nobody needs a
     * column for.
     *
     * `reason` says who put it aside. It is recorded on the way in only, and a
     * restore keeps it (see `InboxItem.archivedReason`).
     */
    async setArchived(
        id: string,
        userId: string,
        archived: boolean,
        reason: InboxArchivedReason = 'user',
    ): Promise<InboxItem | null> {
        const row = await this.findOwned(id, userId);
        if (!row) return null;
        const status: InboxItemStatus = archived
            ? 'archived'
            : row.answeredAt
              ? 'answered'
              : 'open';
        const archivedReason = archivedReasonAfter(row, archived, reason);
        // A column update, not `save(row)`: saving the entity read above would
        // write its (possibly stale) `version` back over a concurrent bump.
        await this.repository.update({ id, userId }, { status, archivedReason });
        return this.findOwned(id, userId);
    }

    /**
     * Record the answer. Owner-scoped CAS on `status='open'` so a
     * double-submit answers once — the second call reports `false` and
     * the caller re-reads the winner's row.
     */
    async markAnswered(
        id: string,
        userId: string,
        answer: { text?: string | null; optionId?: string | null },
        /** Run inside this transaction (an integration item's answer records its event with it). */
        manager?: EntityManager,
    ): Promise<boolean> {
        const result = await (manager ? manager.getRepository(InboxItem) : this.repository)
            .createQueryBuilder()
            .update(InboxItem)
            .set({
                status: 'answered' as InboxItemStatus,
                unread: false,
                answeredAt: new Date(),
                answerText: answer.text ? answer.text.slice(0, INBOX_MAX_REPLY_CHARS) : null,
                answerOptionId: answer.optionId ?? null,
            })
            .where('id = :id', { id })
            .andWhere('userId = :userId', { userId })
            .andWhere('status = :open', { open: 'open' })
            .execute();
        return (result.affected ?? 0) > 0;
    }

    /**
     * Release a claim whose downstream routing blew up, so the human can
     * answer again. Owner-scoped and CAS'd on `status='answered'` so it
     * can only ever undo THIS reply's claim, never reopen an item that
     * was meanwhile archived. `unread` deliberately stays `false`: the
     * human has read it either way.
     */
    async reopen(id: string, userId: string): Promise<boolean> {
        const result = await this.repository
            .createQueryBuilder()
            .update(InboxItem)
            .set({
                status: 'open' as InboxItemStatus,
                answeredAt: null,
                answerText: null,
                answerOptionId: null,
            })
            .where('id = :id', { id })
            .andWhere('userId = :userId', { userId })
            .andWhere('status = :answered', { answered: 'answered' })
            .execute();
        return (result.affected ?? 0) > 0;
    }

    /**
     * Record what the answer did, once it was handed over. Only on an item
     * that still holds an answer: one reopened in the meantime has none.
     */
    async recordAnswerEffect(id: string, userId: string, effect: InboxAnswerEffect): Promise<void> {
        await this.repository
            .createQueryBuilder()
            .update(InboxItem)
            .set({ answerEffect: effect })
            .where('id = :id', { id })
            .andWhere('userId = :userId', { userId })
            .andWhere('answeredAt IS NOT NULL')
            .execute();
    }

    /**
     * Take back the answer read in `row`: the item opens again and the answer
     * moves into `withdrawnAnswers`, in one statement. Compare-and-set on the
     * answer that was read (`answerEffect` holds the moment it was handed
     * over), so a second click withdraws nothing, and never a newer answer.
     */
    async withdrawAnswer(row: InboxItem, withdrawn: InboxWithdrawnAnswer): Promise<boolean> {
        const result = await this.repository
            .createQueryBuilder()
            .update(InboxItem)
            .set({
                status: 'open' as InboxItemStatus,
                answeredAt: null,
                answerText: null,
                answerOptionId: null,
                answerEffect: null,
                withdrawnAnswers: [...(row.withdrawnAnswers ?? []), withdrawn],
            })
            .where('id = :id', { id: row.id })
            .andWhere('userId = :userId', { userId: row.userId })
            .andWhere('status = :answered', { answered: 'answered' })
            .andWhere('answerEffect = :effect', { effect: JSON.stringify(row.answerEffect) })
            .execute();
        return (result.affected ?? 0) > 0;
    }

    /**
     * Put back the answer {@link withdrawAnswer} took, when the record behind
     * the item could not be opened again. Only while the item is still open.
     */
    async restoreAnswer(row: InboxItem): Promise<boolean> {
        const result = await this.repository
            .createQueryBuilder()
            .update(InboxItem)
            .set({
                status: 'answered' as InboxItemStatus,
                answeredAt: row.answeredAt ?? null,
                answerText: row.answerText ?? null,
                answerOptionId: row.answerOptionId ?? null,
                answerEffect: row.answerEffect ?? null,
                withdrawnAnswers: row.withdrawnAnswers ?? null,
            })
            .where('id = :id', { id: row.id })
            .andWhere('userId = :userId', { userId: row.userId })
            .andWhere('status = :open', { open: 'open' })
            .execute();
        return (result.affected ?? 0) > 0;
    }

    /**
     * Hard delete one item, owner-scoped. The inbox row is a MESSAGE,
     * not the system of record (escalations / proposals / runs keep
     * their own rows), so deleting it destroys no audit trail.
     */
    async deleteOwned(id: string, userId: string): Promise<boolean> {
        const result = await this.repository.delete({ id, userId });
        return (result.affected ?? 0) > 0;
    }
}

/** An explicit kind that is not a decision: it matches nothing, never "all three". */
function isNonDecisionKind(kind: InboxItemKind | undefined): boolean {
    if (!kind) return false;
    return !(INBOX_DECISION_KINDS as readonly string[]).includes(kind);
}

/**
 * The reason `setArchived` writes. A restored row always carries one, so the
 * clean-up (which takes rows without one) leaves it with the person who
 * brought it back; an item that was never put aside stays without.
 */
function archivedReasonAfter(
    row: InboxItem,
    archived: boolean,
    reason: InboxArchivedReason,
): InboxArchivedReason | null {
    const recorded = row.archivedReason ?? null;
    if (row.status === 'archived') return recorded ?? reason;
    return archived ? reason : recorded;
}

// ── raw-value normalisers (Postgres and SQLite hand back different shapes) ──

function asString(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) ? numeric : null;
}

/** SQLite returns 1/0, Postgres returns true/false. */
function asBoolean(value: unknown): boolean {
    return value === true || value === 1 || value === '1' || value === 't' || value === 'true';
}

/** A raw `simple-json` column: text on the wire, already-parsed on some drivers. */
function asJson(value: unknown): unknown {
    if (typeof value !== 'string') return value ?? null;
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

/**
 * Works-security (run-token scope) — narrow a query to one Organization
 * (`null` = items with no Organization). `undefined` leaves it untouched.
 */
function applyOrganizationPin(
    qb: SelectQueryBuilder<InboxItem>,
    organizationId: string | null | undefined,
): void {
    if (organizationId === undefined) return;
    if (organizationId === null) {
        qb.andWhere('item.organizationId IS NULL');
    } else {
        qb.andWhere('item.organizationId = :pinnedOrganizationId', {
            pinnedOrganizationId: organizationId,
        });
    }
}
