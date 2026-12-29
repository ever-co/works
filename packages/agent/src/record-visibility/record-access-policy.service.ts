import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    Brackets,
    In,
    type Repository,
    type SelectQueryBuilder,
    type ObjectLiteral,
} from 'typeorm';
import {
    normalizeRecordListView,
    type RecordListView,
    type VisibilityAggregate,
} from '@ever-works/contracts';
import { Agent } from '../entities/agent.entity';
import { Goal } from '../entities/goal.entity';
import { Mission } from '../entities/mission.entity';
import { Organization } from '../entities/organization.entity';
import { OrganizationMember } from '../entities/organization-member.entity';
import { Task } from '../entities/task.entity';
import { TaskApprover } from '../entities/task-approver.entity';
import { TaskAssignee } from '../entities/task-assignee.entity';
import { TaskReviewer } from '../entities/task-reviewer.entity';
import { TaskWatcher } from '../entities/task-watcher.entity';
import { Team } from '../entities/team.entity';
import { TeamMember } from '../entities/team-member.entity';
import { TeamResource } from '../entities/team-resource.entity';
import { Tenant } from '../entities/tenant.entity';
import { User } from '../entities/user.entity';
import { Work } from '../entities/work.entity';
import { WorkMember } from '../entities/work-member.entity';
import { WorkProposal } from '../entities/work-proposal.entity';
import {
    ownershipScopeOf,
    ownershipSqlPredicate,
    type OwnershipScope,
} from '../database/ownership-scope';
import {
    buildCaseInsensitiveLikeClause,
    prepareCaseInsensitiveContainsPattern,
} from '../database/utils';
import type { RecordAccessContext, VisibilityPrincipal } from './record-access.types';
import { visibleToPredicate } from './visible-to';

/** The task participant kinds (spec §3.1). */
export type TaskParticipantKind = 'assignee' | 'approver' | 'reviewer' | 'watcher';

export const ALL_TASK_PARTICIPANT_KINDS: readonly TaskParticipantKind[] = [
    'assignee',
    'approver',
    'reviewer',
    'watcher',
];

/** What decides who reads a Task. */
export type TaskReadBy = Pick<
    Task,
    'id' | 'userId' | 'tenantId' | 'organizationId' | 'visibility' | 'teamId' | 'workId'
>;

/** A person who may read a Task, with the names to find them by. */
export type TaskReader = Pick<User, 'id' | 'username' | 'displayName' | 'slug'>;

const TASK_READER_NAME_COLUMNS = ['username', 'displayName', 'slug'] as const;

function isReadByOrganization(task: TaskReadBy): boolean {
    return Boolean(task.organizationId) && task.visibility === 'organization';
}

/**
 * Whether the Task's workspace opens to this person at all. An Organization is open to its
 * own Tenant only, while a Work of it can have members from anywhere.
 */
export function sharesTenantOf(
    task: Pick<Task, 'tenantId' | 'organizationId'>,
    person: Pick<User, 'tenantId'>,
): boolean {
    if (!task.organizationId) return true;
    if (!task.tenantId) return false;
    return person.tenantId === task.tenantId;
}

/**
 * `RecordAccessPolicy` — who may read, comment on and transition a task, goal,
 * mission, idea or agent (EW-P1-3, `docs/specs/features/record-visibility/spec.md`
 * §3–§4). Ownership is unchanged: owners keep every right they have today, and the
 * `mine` view is exactly today's list. Visibility only ADDS readers.
 *
 * Read: {@link contextFor} resolves the caller's roster, Teams and Works once per
 * request, and {@link applyVisibleTo} composes `visibleTo(principal)` into a query.
 *
 * Write (spec §4): writes stay with the owner and the existing role rules;
 * participants (assignee, approver, reviewer) may transition a task; anyone who can
 * read a task may comment on it.
 */
@Injectable()
export class RecordAccessPolicy {
    constructor(
        @InjectRepository(OrganizationMember)
        private readonly members: Repository<OrganizationMember>,
        @InjectRepository(Organization)
        private readonly organizations: Repository<Organization>,
        @InjectRepository(Tenant)
        private readonly tenants: Repository<Tenant>,
        @InjectRepository(TeamMember)
        private readonly teamMembers: Repository<TeamMember>,
        @InjectRepository(Team)
        private readonly teams: Repository<Team>,
        @InjectRepository(WorkMember)
        private readonly workMembers: Repository<WorkMember>,
        @InjectRepository(Work)
        private readonly works: Repository<Work>,
        @InjectRepository(TaskAssignee)
        private readonly assignees: Repository<TaskAssignee>,
        @InjectRepository(TaskApprover)
        private readonly approvers: Repository<TaskApprover>,
        @InjectRepository(TaskReviewer)
        private readonly reviewers: Repository<TaskReviewer>,
        @InjectRepository(TaskWatcher)
        private readonly watchers: Repository<TaskWatcher>,
        @InjectRepository(Task)
        private readonly taskRows: Repository<Task>,
        @InjectRepository(Goal)
        private readonly goalRows: Repository<Goal>,
        @InjectRepository(Mission)
        private readonly missionRows: Repository<Mission>,
        @InjectRepository(WorkProposal)
        private readonly ideaRows: Repository<WorkProposal>,
        @InjectRepository(Agent)
        private readonly agentRows: Repository<Agent>,
    ) {}

    /** The table of an aggregate. */
    repositoryFor(aggregate: VisibilityAggregate): Repository<ObjectLiteral> {
        switch (aggregate) {
            case 'task':
                return this.taskRows as unknown as Repository<ObjectLiteral>;
            case 'goal':
                return this.goalRows as unknown as Repository<ObjectLiteral>;
            case 'mission':
                return this.missionRows as unknown as Repository<ObjectLiteral>;
            case 'idea':
                return this.ideaRows as unknown as Repository<ObjectLiteral>;
            case 'agent':
                return this.agentRows as unknown as Repository<ObjectLiteral>;
        }
    }

    /**
     * `contextFor` answers, memoized per (user, organization) for a moment: a board
     * reads every column through the list path, and each column would otherwise run
     * the roster / Team / Work lookups again. Short enough that a membership change is
     * visible on the next request.
     */
    private readonly contextMemo = new Map<
        string,
        { at: number; value: Promise<RecordAccessContext> }
    >();
    private static readonly CONTEXT_MEMO_MS = 2_000;

    /** Normalize a `?view=` query value; unknown or missing = `mine`. */
    static view(value?: string | null): RecordListView {
        return normalizeRecordListView(value);
    }

    /**
     * Resolve everything the read predicate needs for one request.
     *
     * Personal scope (`organizationId` null) needs nothing: personal rows are always
     * `private`, so reads there stay owner-only.
     */
    async contextFor(
        principal: VisibilityPrincipal,
        scope?: OwnershipScope | null,
    ): Promise<RecordAccessContext> {
        const organizationId = scope?.organizationId ?? null;
        const base: RecordAccessContext = {
            principal,
            organizationId,
            isOrganizationMember: false,
            teamIds: [],
            workIds: [],
        };
        if (principal.kind !== 'user' || !organizationId) return base;

        const key = `${principal.userId}:${organizationId}`;
        const now = Date.now();
        const memo = this.contextMemo.get(key);
        if (memo && now - memo.at < RecordAccessPolicy.CONTEXT_MEMO_MS) return memo.value;
        const value = this.resolveUserContext(base, principal.userId, organizationId);
        this.contextMemo.set(key, { at: now, value });
        value.catch(() => this.contextMemo.delete(key));
        if (this.contextMemo.size > 500) {
            for (const [entryKey, entry] of this.contextMemo) {
                if (now - entry.at >= RecordAccessPolicy.CONTEXT_MEMO_MS) {
                    this.contextMemo.delete(entryKey);
                }
            }
        }
        return value;
    }

    private async resolveUserContext(
        base: RecordAccessContext,
        userId: string,
        organizationId: string,
    ): Promise<RecordAccessContext> {
        const principal = { kind: 'user' as const, userId };
        const [isOrganizationMember, teamIds, workIds] = await Promise.all([
            this.isOrganizationMember(organizationId, principal.userId),
            this.teamIdsFor(organizationId, principal.userId),
            this.workIdsFor(principal.userId),
        ]);
        return { ...base, isOrganizationMember, teamIds, workIds };
    }

    /**
     * The authoritative Organization roster (spec §6): a roster row, or the Tenant
     * owner (a member of every Organization of their Tenant by construction — no row is
     * ever written for them). Also the act-as check for integration writes (EW-P1-2).
     */
    async isOrganizationMember(organizationId: string, userId: string): Promise<boolean> {
        const row = await this.members.findOne({
            where: { organizationId, userId },
            select: { id: true },
        });
        if (row) return true;
        const organization = await this.organizations.findOne({
            where: { id: organizationId },
            select: { id: true, tenantId: true },
        });
        if (!organization?.tenantId) return false;
        const tenant = await this.tenants.findOne({
            where: { id: organization.tenantId },
            select: { id: true, ownerUserId: true },
        });
        return tenant?.ownerUserId === userId;
    }

    /** The Organization's Teams the user is a member of. */
    async teamIdsFor(organizationId: string, userId: string): Promise<string[]> {
        const memberships = await this.teamMembers.find({
            where: { memberType: 'user', memberId: userId },
            select: { id: true, teamId: true },
        });
        if (memberships.length === 0) return [];
        const teams = await this.teams.find({
            where: { id: In([...new Set(memberships.map((m) => m.teamId))]), organizationId },
            select: { id: true },
        });
        return teams.map((team) => team.id);
    }

    /** Works the user owns or is a member of. */
    async workIdsFor(userId: string): Promise<string[]> {
        const [owned, memberOf] = await Promise.all([
            this.works.find({ where: { userId }, select: { id: true } }),
            this.workMembers.find({ where: { userId }, select: { id: true, workId: true } }),
        ]);
        return [...new Set([...owned.map((w) => w.id), ...memberOf.map((m) => m.workId)])];
    }

    /** Compose `visibleTo(principal)` into a query builder whose alias is `alias`. */
    applyVisibleTo<T extends ObjectLiteral>(
        qb: SelectQueryBuilder<T>,
        alias: string,
        aggregate: VisibilityAggregate,
        context: RecordAccessContext,
        view: RecordListView,
        parameterPrefix?: string,
    ): SelectQueryBuilder<T> {
        const predicate = visibleToPredicate({
            alias,
            aggregate,
            context,
            view,
            escape: (identifier) => qb.connection.driver.escape(identifier),
            parameterPrefix,
        });
        return qb.andWhere(predicate.clause, predicate.parameters);
    }

    /**
     * A list through `visibleTo(principal)` in the active scope — the shared / org tabs
     * of goals, missions, ideas and agents. `refine` adds the caller's own filters; the
     * order is the caller's (default `updatedAt DESC`), always ending on `id ASC` so
     * offset pages never overlap.
     */
    async listVisible<T extends ObjectLiteral>(input: {
        aggregate: VisibilityAggregate;
        userId: string;
        scope?: OwnershipScope | null;
        view: RecordListView;
        refine?: (qb: SelectQueryBuilder<T>, alias: string) => void;
        /**
         * Free-text search over these columns, case-insensitive with LIKE wildcards
         * escaped — the same rule as the owner lists, so switching tabs never turns a
         * literal `%` / `_` into a wildcard.
         */
        search?: { term?: string; columns: readonly string[] };
        orderBy?: { column: string; direction: 'ASC' | 'DESC' };
        take?: number;
        skip?: number;
    }): Promise<{ rows: T[]; total: number }> {
        const alias = 'rec';
        const qb = await this.visibleQuery<T>(
            this.repositoryFor(input.aggregate) as unknown as Repository<T>,
            alias,
            input.aggregate,
            input.userId,
            input.scope,
            input.view,
        );
        input.refine?.(qb, alias);
        const pattern = prepareCaseInsensitiveContainsPattern(input.search?.term);
        if (pattern && input.search && input.search.columns.length > 0) {
            qb.andWhere(
                `(${input.search.columns
                    .map((column) =>
                        buildCaseInsensitiveLikeClause(`${alias}.${column}`, 'visSearch'),
                    )
                    .join(' OR ')})`,
                { visSearch: pattern },
            );
        }
        const total = await qb.getCount();
        const order = input.orderBy ?? { column: 'updatedAt', direction: 'DESC' as const };
        qb.orderBy(`${alias}.${order.column}`, order.direction).addOrderBy(`${alias}.id`, 'ASC');
        if (input.take !== undefined) qb.take(input.take);
        if (input.skip !== undefined) qb.skip(input.skip);
        return { rows: await qb.getMany(), total };
    }

    /**
     * One row by id that the user may READ but does not own (the get-by-id fallback
     * after the owner lookup 404s). `null` → the caller answers 404, so existence
     * never leaks. Personal scope always answers `null`.
     */
    async findVisibleNotOwned<T extends ObjectLiteral>(input: {
        aggregate: VisibilityAggregate;
        userId: string;
        id: string;
        scope?: OwnershipScope | null;
        /** Tasks: answer as if the user watched nothing. */
        withoutWatching?: boolean;
    }): Promise<T | null> {
        if (!input.scope?.organizationId) return null;
        const alias = 'rec';
        const qb = await this.visibleQuery<T>(
            this.repositoryFor(input.aggregate) as unknown as Repository<T>,
            alias,
            input.aggregate,
            input.userId,
            input.scope,
            'shared-or-org',
            input.withoutWatching,
        );
        qb.andWhere(`${alias}.id = :visRecordId`, { visRecordId: input.id });
        qb.andWhere(`${alias}.userId <> :visNotOwner`, { visNotOwner: input.userId });
        return qb.getOne();
    }

    /** Those of `ids` that {@link findVisibleNotOwned} would find, with one query for all of them. */
    async visibleNotOwnedAmong(input: {
        aggregate: VisibilityAggregate;
        userId: string;
        ids: readonly string[];
        scope?: OwnershipScope | null;
    }): Promise<Set<string>> {
        if (!input.scope?.organizationId) return new Set();
        if (input.ids.length === 0) return new Set();
        const alias = 'rec';
        const qb = await this.visibleQuery(
            this.repositoryFor(input.aggregate),
            alias,
            input.aggregate,
            input.userId,
            input.scope,
            'shared-or-org',
        );
        qb.andWhere(`${alias}.id IN (:...visRecordIds)`, { visRecordIds: [...input.ids] });
        qb.andWhere(`${alias}.userId <> :visNotOwner`, { visNotOwner: input.userId });
        const rows = await qb.select(`${alias}.id`).getMany();
        return new Set(rows.map((row) => String(row.id)));
    }

    private async visibleQuery<T extends ObjectLiteral>(
        repository: Repository<T>,
        alias: string,
        aggregate: VisibilityAggregate,
        userId: string,
        scope: OwnershipScope | null | undefined,
        view: RecordListView | 'shared-or-org',
        withoutWatching?: boolean,
    ): Promise<SelectQueryBuilder<T>> {
        const context = await this.contextFor({ kind: 'user', userId }, scope);
        const qb = repository.createQueryBuilder(alias);
        const predicate = visibleToPredicate({
            alias,
            aggregate,
            context,
            view: view === 'shared-or-org' ? 'organization' : view,
            escape: (identifier) => qb.connection.driver.escape(identifier),
            withoutWatching,
        });
        qb.where(predicate.clause, predicate.parameters);
        const scopePredicate = ownershipSqlPredicate(alias, scope ?? undefined, 'visScope');
        if (scopePredicate) qb.andWhere(scopePredicate.clause, scopePredicate.parameters);
        return qb;
    }

    /**
     * Those of `userIds` who may read the task now, their watching left aside: who still gets a
     * notice about a task they put themselves on. A task that is gone has no readers.
     */
    async taskReadersAmong(taskId: string, userIds: readonly string[]): Promise<Set<string>> {
        const readers = new Set<string>();
        const task = await this.taskRows.findOne({
            where: { id: taskId },
            select: { id: true, userId: true, tenantId: true, organizationId: true },
        });
        if (!task) return readers;
        const scope = ownershipScopeOf(task);
        for (const userId of userIds) {
            const readable =
                userId === task.userId ||
                (await this.findVisibleNotOwned({
                    aggregate: 'task',
                    userId,
                    id: taskId,
                    scope,
                    withoutWatching: true,
                }));
            if (readable) readers.add(userId);
        }
        return readers;
    }

    /** Whether the user takes part in the task as one of `kinds`. */
    async isTaskParticipant(
        taskId: string,
        userId: string,
        kinds: readonly TaskParticipantKind[] = ALL_TASK_PARTICIPANT_KINDS,
    ): Promise<boolean> {
        const checks: Array<Promise<number>> = [];
        if (kinds.includes('assignee')) {
            checks.push(
                this.assignees.count({
                    where: { taskId, assigneeType: 'user', assigneeId: userId },
                }),
            );
        }
        if (kinds.includes('approver')) {
            checks.push(
                this.approvers.count({
                    where: { taskId, approverType: 'user', approverId: userId },
                }),
            );
        }
        if (kinds.includes('reviewer')) {
            checks.push(
                this.reviewers.count({
                    where: { taskId, reviewerType: 'user', reviewerId: userId },
                }),
            );
        }
        if (kinds.includes('watcher')) {
            checks.push(this.watchers.count({ where: { taskId, userId, selfAdded: false } }));
        }
        const counts = await Promise.all(checks);
        return counts.some((count) => count > 0);
    }

    /**
     * The people who may read a Task, by name: the rule of `visibleTo` turned around, for a
     * list to pick from. Active accounts of the Task's own Tenant only (see
     * {@link sharesTenantOf}), and none whose username is an e-mail address,
     * which the list would give away. Before a person is told anything about the Task, the
     * rule itself is asked for that person.
     */
    async findTaskReaders(
        task: TaskReadBy,
        options: { search?: string; exceptUserId?: string; limit: number },
    ): Promise<TaskReader[]> {
        const readerIds = await this.connectedReaderIds(task);
        const query = this.taskRows.manager
            .createQueryBuilder(User, 'person')
            .select(['person.id', 'person.username', 'person.displayName', 'person.slug']);
        const onRoster = query
            .subQuery()
            .select('1')
            .from(OrganizationMember, 'roster')
            .where('roster.organizationId = :readerOrganizationId')
            .andWhere('roster.userId = person.id')
            .getQuery();
        query
            .where(
                new Brackets((reader) => {
                    reader.where('person.id IN (:...readerIds)', { readerIds });
                    if (!isReadByOrganization(task)) return;
                    reader.orWhere(`EXISTS ${onRoster}`, {
                        readerOrganizationId: task.organizationId,
                    });
                }),
            )
            .andWhere('person.isActive = :readerIsActive', { readerIsActive: true })
            .andWhere('person.username NOT LIKE :readerEmail', { readerEmail: '%@%' });
        if (task.organizationId) {
            query.andWhere('person.tenantId = :readerTenantId', { readerTenantId: task.tenantId });
        }
        if (options.exceptUserId) {
            query.andWhere('person.id <> :exceptReader', { exceptReader: options.exceptUserId });
        }
        const pattern = prepareCaseInsensitiveContainsPattern(options.search);
        if (pattern) {
            const matches = TASK_READER_NAME_COLUMNS.map((column) =>
                buildCaseInsensitiveLikeClause(`person.${column}`, 'readerSearch'),
            );
            query.andWhere(`(${matches.join(' OR ')})`, { readerSearch: pattern });
        }
        return query.orderBy('person.username', 'ASC').take(options.limit).getMany();
    }

    /** Every reader of a Task except those it reaches only through the Organization's roster. */
    private async connectedReaderIds(task: TaskReadBy): Promise<string[]> {
        if (!task.organizationId) return [task.userId];
        const groups = [[task.userId], await this.participantIds(task.id)];
        if (task.visibility !== 'private') {
            groups.push(await this.teamReaderIds(task, task.organizationId));
            groups.push(await this.workReaderIds(task.workId));
        }
        if (isReadByOrganization(task)) {
            groups.push(await this.tenantOwnerIds(task.organizationId));
        }
        return [...new Set(groups.flat())];
    }

    private async participantIds(taskId: string): Promise<string[]> {
        const [assignees, approvers, reviewers, watchers] = await Promise.all([
            this.assignees.find({ where: { taskId, assigneeType: 'user' } }),
            this.approvers.find({ where: { taskId, approverType: 'user' } }),
            this.reviewers.find({ where: { taskId, reviewerType: 'user' } }),
            this.watchers.find({ where: { taskId } }),
        ]);
        return [
            ...assignees.map((row) => row.assigneeId),
            ...approvers.map((row) => row.approverId),
            ...reviewers.map((row) => row.reviewerId),
            ...watchers.map((row) => row.userId),
        ];
    }

    private async teamReaderIds(task: TaskReadBy, organizationId: string): Promise<string[]> {
        const shared = await this.taskRows.manager.find(TeamResource, {
            where: { resourceType: 'task', resourceId: task.id },
        });
        const teamIds = shared.map((row) => row.teamId);
        if (task.teamId) teamIds.push(task.teamId);
        if (teamIds.length === 0) return [];
        const teams = await this.teams.find({
            where: { id: In(teamIds), organizationId },
            select: { id: true },
        });
        if (teams.length === 0) return [];
        const members = await this.teamMembers.find({
            where: { teamId: In(teams.map((team) => team.id)), memberType: 'user' },
        });
        return members.map((member) => member.memberId);
    }

    private async workReaderIds(workId?: string | null): Promise<string[]> {
        if (!workId) return [];
        const [work, members] = await Promise.all([
            this.works.findOne({ where: { id: workId }, select: { id: true, userId: true } }),
            this.workMembers.find({ where: { workId } }),
        ]);
        const readers = members.map((member) => member.userId);
        if (work) readers.push(work.userId);
        return readers;
    }

    private async tenantOwnerIds(organizationId: string): Promise<string[]> {
        const organization = await this.organizations.findOne({
            where: { id: organizationId },
            select: { id: true, tenantId: true },
        });
        if (!organization?.tenantId) return [];
        const tenant = await this.tenants.findOne({
            where: { id: organization.tenantId },
            select: { id: true, ownerUserId: true },
        });
        if (!tenant?.ownerUserId) return [];
        return [tenant.ownerUserId];
    }
}
