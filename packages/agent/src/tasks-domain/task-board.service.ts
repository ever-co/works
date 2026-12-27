import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import type { RecordListView } from '@ever-works/contracts';
import {
    clampTaskBoardColumnLimit,
    findTaskBoardColumn,
    resolveTaskBoardSort,
    resolveTaskBoardTerminalWindow,
    taskBoardColumnsFor,
    taskBoardStallCutoff,
    TASK_BOARD_DEFAULT_STALL_AFTER_DAYS,
    TASK_BOARD_TERMINAL_WINDOW_ALL,
    type TaskBoardColumnDef,
    type TaskBoardLayout,
    type TaskBoardSort,
    type TaskBoardTerminalWindow,
} from '@ever-works/contracts';
import type { TaskPriority, TaskStatus } from '../entities/task.entity';
import type { ListTasksFilter } from '../database/repositories/task.repository';
import {
    InboxItemRepository,
    type OpenTaskDecisions,
} from '../database/repositories/inbox-item.repository';
import type { OwnershipScope } from '../database/ownership-scope';
import { TasksService, type TaskWithRun } from './tasks.service';

const DAY_MS = 86_400_000;

/** Everything a board read can be asked for. Every field is optional. */
export interface TaskBoardInput {
    /** Column table to group by. Default `status`. */
    layout?: TaskBoardLayout;
    /** Cards per column, clamped 1..100. Default 50. */
    columnLimit?: number;
    /**
     * Days of `done` / `cancelled` history, clamped 1..90. Default 7.
     * `'all'` applies no recency bound: every completed Task, of any age.
     */
    terminalWindowDays?: TaskBoardTerminalWindow;
    /**
     * Card order inside every column. Default `priority` (stalled first,
     * then p0 → p4, then oldest update); `updated` is most recently updated
     * first — the order Task lists have always used.
     */
    sort?: TaskBoardSort;
    /**
     * Restrict the board to these statuses. A column holding none of them
     * reads as empty without a query. Omitted = every status.
     */
    status?: TaskStatus[];
    priority?: TaskPriority | TaskPriority[];
    label?: string;
    search?: string;
    missionId?: string;
    ideaId?: string;
    workId?: string;
    teamId?: string;
    agentId?: string;
    goalId?: string;
    /** Default false: only top-level Tasks become cards. */
    includeSubtasks?: boolean;
    /** Default false: recurring templates are schedules, not cards. */
    includeTemplates?: boolean;
    /** Default false: Tasks a Trigger keeps off the board stay off. */
    includeHidden?: boolean;
    /** Focus layout only — show the toggle-only Cancelled column. */
    includeCancelled?: boolean;
    /** Default false. `true` = only Tasks with an open decision of the caller. */
    waitingOnYou?: boolean;
    /** Record visibility (EW-P1-3) list tab. Default `mine` — today's board. */
    view?: RecordListView;
    /** Clock override for tests; production reads the wall clock. */
    now?: Date;
}

/**
 * A Task row with what waits for the caller on it. `null` = nothing waits. The field is
 * absent when the read failed: a card then shows nothing rather than a wrong "nothing waits".
 */
export type TaskWithOpenDecisions<T = TaskWithRun> = T & {
    openDecisions?: OpenTaskDecisions | null;
};

export interface TaskBoardCounters {
    /**
     * Tasks with at least one open decision of the caller, across every column shown and
     * under the active filters. `null` = could not be counted.
     */
    waitingOnYou: number | null;
}

export interface TaskBoardColumnResult {
    key: string;
    statuses: TaskStatus[];
    /**
     * True total of Tasks in this column under the active filters — never the
     * number of cards returned. Comes from the same query as the cards.
     */
    total: number;
    cards: TaskWithOpenDecisions[];
    offset: number;
    limit: number;
    /** True when this column's read failed; the other columns still render. */
    failed: boolean;
}

export interface TaskBoardResult {
    layout: TaskBoardLayout;
    columns: TaskBoardColumnResult[];
    columnLimit: number;
    /** The window applied: a number of days, or `'all'` for no bound. */
    terminalWindowDays: TaskBoardTerminalWindow;
    /** The card order applied. */
    sort: TaskBoardSort;
    counters: TaskBoardCounters;
}

/**
 * Task board — the read model behind the board view of `/tasks`.
 *
 * Why it exists: the board used to be handed one 50-row page with no status
 * filter and render each column's header as the length of whatever that page
 * happened to contain. Every count was a page count. This service reads each
 * column on its own, so a header is the column's true total and "show more"
 * pages one column without re-reading the others.
 *
 * Each column is ONE call to {@link TasksService.list}: its `total` is the
 * count under the exact predicate that produced its cards, so a count and its
 * cards cannot disagree by construction. Reusing `list` also reuses what it
 * already guarantees — owner + Organization scoping, the reachable-Work
 * filter, and the batched latest-run embed — rather than re-implementing any
 * of it here.
 *
 * Columns read in parallel and fail independently: a column whose read
 * throws comes back `failed` and empty while the rest render. Only when every
 * column fails does the read itself fail.
 *
 * What waits for the caller (open decisions of My Decisions) is one more read for
 * the whole page of cards plus one count. Either can fail without the board failing.
 */
@Injectable()
export class TaskBoardService {
    private readonly logger = new Logger(TaskBoardService.name);

    constructor(
        private readonly tasks: TasksService,
        @Optional() private readonly inboxItems?: InboxItemRepository,
    ) {}

    async getBoard(
        userId: string,
        input: TaskBoardInput = {},
        scope?: OwnershipScope,
    ): Promise<TaskBoardResult> {
        const layout = input.layout ?? 'status';
        const columnLimit = clampTaskBoardColumnLimit(input.columnLimit);
        const terminalWindowDays = resolveTaskBoardTerminalWindow(input.terminalWindowDays);
        const sort = resolveTaskBoardSort(input.sort);
        const filter = this.buildBoardFilter(userId, input);
        const columns = taskBoardColumnsFor(layout, {
            includeCancelled: input.includeCancelled === true,
        });

        const [settled, waitingOnYou] = await Promise.all([
            Promise.allSettled(
                columns.map((column) =>
                    this.readColumn(userId, filter, input, column, 0, columnLimit, scope),
                ),
            ),
            this.countWaitingOnYou(userId, filter, input, columns, scope),
        ]);
        const failures = settled.filter(
            (entry): entry is PromiseRejectedResult => entry.status === 'rejected',
        );
        if (failures.length > 0 && failures.length === settled.length) {
            throw failures[0].reason;
        }

        const results = settled.map((entry, index): TaskBoardColumnResult => {
            if (entry.status === 'fulfilled') return entry.value;
            const column = columns[index];
            this.logger.warn(
                `Task board column "${column.key}" failed to load: ${String(entry.reason)}`,
            );
            return {
                key: column.key,
                statuses: [...column.statuses] as TaskStatus[],
                total: 0,
                cards: [],
                offset: 0,
                limit: columnLimit,
                failed: true,
            };
        });

        return {
            layout,
            columnLimit,
            terminalWindowDays,
            sort,
            counters: { waitingOnYou },
            columns: await this.withOpenDecisionCards(userId, results),
        };
    }

    /**
     * One column, for "show more". Same predicate and same order as the
     * column in {@link getBoard}, so offset N here is exactly the row the
     * board read would have returned at position N.
     */
    async getColumn(
        userId: string,
        input: TaskBoardInput,
        columnKey: string,
        offset: number,
        scope?: OwnershipScope,
    ): Promise<TaskBoardColumnResult> {
        const layout = input.layout ?? 'status';
        const column = findTaskBoardColumn(layout, columnKey);
        if (!column) {
            throw new BadRequestException(`Unknown ${layout} board column: ${columnKey}`);
        }
        const safeOffset = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;
        const result = await this.readColumn(
            userId,
            this.buildBoardFilter(userId, input),
            input,
            column,
            safeOffset,
            clampTaskBoardColumnLimit(input.columnLimit),
            scope,
        );
        const [withDecisions] = await this.withOpenDecisionCards(userId, [result]);
        return withDecisions;
    }

    /**
     * Each row with the caller's open decisions on it, from one read for all rows. The rows
     * come back unchanged when that read fails, and in the order they were given.
     */
    async attachOpenDecisions<T extends { id: string }>(
        userId: string,
        rows: T[],
    ): Promise<Array<TaskWithOpenDecisions<T>>> {
        if (!this.inboxItems || rows.length === 0) return rows;
        try {
            const taskIds = rows.map((row) => row.id);
            const byTask = await this.inboxItems.findOpenDecisionsByTask(userId, taskIds);
            return rows.map((row) => ({ ...row, openDecisions: byTask.get(row.id) ?? null }));
        } catch (err) {
            this.logger.warn(`Open decisions of ${rows.length} Tasks failed to load: ${err}`);
            return rows;
        }
    }

    private async withOpenDecisionCards(
        userId: string,
        columns: TaskBoardColumnResult[],
    ): Promise<TaskBoardColumnResult[]> {
        const cards = await this.attachOpenDecisions(
            userId,
            columns.flatMap((column) => column.cards),
        );
        let next = 0;
        return columns.map((column) => {
            const start = next;
            next += column.cards.length;
            return { ...column, cards: cards.slice(start, next) };
        });
    }

    /** The header count: one count over every status the board shows, never a sum of cards. */
    private async countWaitingOnYou(
        userId: string,
        filter: ListTasksFilter,
        input: TaskBoardInput,
        columns: readonly TaskBoardColumnDef[],
        scope?: OwnershipScope,
    ): Promise<number | null> {
        if (!this.inboxItems) return null;
        const status = columns.flatMap((column) => this.statusesShown(column, input));
        if (status.length === 0) return 0;
        try {
            const waiting: ListTasksFilter = { ...filter, status, waitingOnUserId: userId };
            const { total } = await this.tasks.list(userId, { ...waiting, limit: 1 }, {}, scope);
            return total;
        } catch (err) {
            this.logger.warn(`Tasks waiting on the caller could not be counted: ${err}`);
            return null;
        }
    }

    /**
     * THE board predicate. Built once per read and handed unchanged to every
     * column, so the only thing that differs between two columns is their
     * statuses. Every toggle flips exactly one field; the sort changes only
     * the order fields, never which rows match.
     */
    private buildBoardFilter(userId: string, input: TaskBoardInput): ListTasksFilter {
        const now = input.now ?? new Date();
        const terminalWindowDays = resolveTaskBoardTerminalWindow(input.terminalWindowDays);
        const sort = resolveTaskBoardSort(input.sort);
        let filter: ListTasksFilter = {
            priority: input.priority,
            label: input.label,
            search: input.search,
            missionId: input.missionId,
            ideaId: input.ideaId,
            workId: input.workId,
            teamId: input.teamId,
            agentId: input.agentId,
            goalId: input.goalId,
            includeHidden: input.includeHidden === true,
            view: input.view,
        };
        // All time = no recency predicate at all, so the count and the page
        // cover every completed Task. Paging per column keeps it cheap.
        if (terminalWindowDays !== TASK_BOARD_TERMINAL_WINDOW_ALL) {
            filter.terminalUpdatedSince = new Date(now.getTime() - terminalWindowDays * DAY_MS);
        }
        if (sort === 'updated') {
            filter.orderBy = 'updatedAt';
        } else {
            filter.orderBy = 'stalledThenPriority';
            filter.stallCutoff = taskBoardStallCutoff(now, TASK_BOARD_DEFAULT_STALL_AFTER_DAYS);
        }
        if (input.includeSubtasks !== true) filter.parentTaskId = 'none';
        if (input.includeTemplates !== true) filter.isRecurring = false;
        if (input.waitingOnYou === true) filter.waitingOnUserId = userId;
        return filter;
    }

    /** The statuses of one column that the status filter leaves in. */
    private statusesShown(column: TaskBoardColumnDef, input: TaskBoardInput): TaskStatus[] {
        const statuses = [...column.statuses] as TaskStatus[];
        const wanted = input.status;
        if (!wanted?.length) return statuses;
        return statuses.filter((status) => wanted.includes(status));
    }

    private async readColumn(
        userId: string,
        filter: ListTasksFilter,
        input: TaskBoardInput,
        column: TaskBoardColumnDef,
        offset: number,
        limit: number,
        scope?: OwnershipScope,
    ): Promise<TaskBoardColumnResult> {
        const statuses = this.statusesShown(column, input);
        const empty: TaskBoardColumnResult = {
            key: column.key,
            statuses: [...column.statuses] as TaskStatus[],
            total: 0,
            cards: [],
            offset,
            limit,
            failed: false,
        };
        if (statuses.length === 0) return empty;

        const { rows, total } = await this.tasks.list(
            userId,
            {
                ...filter,
                status: statuses.length === 1 ? statuses[0] : statuses,
                limit,
                offset,
            },
            { includeRun: true },
            scope,
        );
        return { ...empty, total, cards: rows };
    }
}
