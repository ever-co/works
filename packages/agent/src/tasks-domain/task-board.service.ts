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
import type { Task, TaskPriority, TaskStatus } from '../entities/task.entity';
import type {
    ListTasksFilter,
    TaskName,
    TaskSubtaskCount,
} from '../database/repositories/task.repository';
import {
    InboxItemRepository,
    type OpenTaskDecisions,
} from '../database/repositories/inbox-item.repository';
import type { OwnershipScope } from '../database/ownership-scope';
import { describeCron, describeRrule } from '../schedules/cadence';
import { recurrenceState, type RecurrenceState } from './recurrence';
import { TasksService, type TaskWithRun } from './tasks.service';

const DAY_MS = 86_400_000;

/** Recurring Tasks one board read names; the count beside them is of all. */
const RECURRING_TASKS_MAX = 100;

/** The strip above the columns: those that will run first, those that never will again last. */
const RECURRING_ORDER: Record<RecurrenceState, number> = { active: 0, paused: 1, ended: 2 };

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
    /**
     * Default false: only top-level Tasks become cards. `true` = every sub-task is a card too.
     * `'orphans'` = only those whose parent is not on the board under the active filters, so
     * that a filter never hides a matching sub-task behind a card that is not shown.
     */
    includeSubtasks?: boolean | 'orphans';
    /** Default false: recurring templates are schedules, not cards. */
    includeTemplates?: boolean;
    /** Default false. `true` = also name the recurring Tasks ({@link TaskBoardResult.recurring}). */
    includeRecurring?: boolean;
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

/** A Task row with its place among sub-tasks. A field is absent when its read failed. */
export type TaskWithFamily<T> = T & {
    /** Its direct sub-tasks. `null` = it has none. */
    subtasks?: TaskSubtaskCount | null;
    /** The Task it is a sub-task of. `null` = none, or one the caller may not see. */
    parent?: TaskName | null;
};

export type TaskBoardCard = TaskWithFamily<TaskWithOpenDecisions>;

/** A recurring Task as the strip above the columns names it. */
export interface TaskBoardRecurringTask extends TaskName {
    state: RecurrenceState;
    /** The stored rhythm, a cron expression or a rule; the client words it in its language. */
    cadenceRaw: string | null;
    /** The rhythm in English, for a rhythm the client cannot word. */
    cadenceHuman: string;
    /** The zone the times of the rhythm are in. */
    timezone: string;
    /** `null` unless it is active. */
    nextOccurrenceAt: Date | null;
    /** When an ended one last made a Task. `null` = never, or it has not ended. */
    lastOccurrenceAt: Date | null;
}

export interface TaskBoardRecurring {
    /** All recurring Tasks under the filters, also those beyond the ones named. */
    total: number;
    tasks: TaskBoardRecurringTask[];
}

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
    cards: TaskBoardCard[];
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
    /** Only with `includeRecurring`. `null` = could not be read. */
    recurring?: TaskBoardRecurring | null;
}

function toRecurringTask(
    task: Task,
    state: RecurrenceState,
    lastOccurrenceAt: Date | null,
): TaskBoardRecurringTask {
    let cadenceHuman = describeRrule(task.recurrenceRule);
    if (task.recurrenceCron) cadenceHuman = describeCron(task.recurrenceCron);
    let nextOccurrenceAt: Date | null = null;
    if (state === 'active') nextOccurrenceAt = task.nextOccurrenceAt ?? null;
    return {
        id: task.id,
        slug: task.slug,
        title: task.title,
        state,
        cadenceRaw: task.recurrenceCron ?? task.recurrenceRule ?? null,
        cadenceHuman,
        timezone: task.recurrenceTimezone || 'UTC',
        nextOccurrenceAt,
        lastOccurrenceAt,
    };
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
 * the whole page of cards plus one count. The sub-task counts, the names of the parents
 * and the recurring Tasks are one read each. Any of them can fail without the board failing.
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

        const [settled, waitingOnYou, recurring] = await Promise.all([
            Promise.allSettled(
                columns.map((column) =>
                    this.readColumn(userId, filter, input, column, 0, columnLimit, scope),
                ),
            ),
            this.countWaitingOnYou(userId, filter, input, columns, scope),
            this.readRecurring(userId, filter, input, scope),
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

        const board: TaskBoardResult = {
            layout,
            columnLimit,
            terminalWindowDays,
            sort,
            counters: { waitingOnYou },
            columns: await this.withCardDetails(userId, results, input, scope),
        };
        if (recurring !== undefined) board.recurring = recurring;
        return board;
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
        const [detailed] = await this.withCardDetails(userId, [result], input, scope);
        return detailed;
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

    /** The cards of all columns with everything that is read once for the whole page. */
    private async withCardDetails(
        userId: string,
        columns: TaskBoardColumnResult[],
        input: TaskBoardInput,
        scope?: OwnershipScope,
    ): Promise<TaskBoardColumnResult[]> {
        const rows = columns.flatMap((column) => column.cards);
        const withDecisions = await this.attachOpenDecisions(userId, rows);
        const withCounts = await this.attachSubtaskCounts(userId, withDecisions, input, scope);
        const cards = await this.attachParents(userId, withCounts, input, scope);
        let next = 0;
        return columns.map((column) => {
            const start = next;
            next += column.cards.length;
            return { ...column, cards: cards.slice(start, next) };
        });
    }

    private async attachSubtaskCounts(
        userId: string,
        cards: TaskBoardCard[],
        input: TaskBoardInput,
        scope?: OwnershipScope,
    ): Promise<TaskBoardCard[]> {
        if (cards.length === 0) return cards;
        try {
            const taskIds = cards.map((card) => card.id);
            const options = { view: input.view, includeHidden: input.includeHidden };
            const counts = await this.tasks.countSubtasks(userId, taskIds, options, scope);
            return cards.map((card) => ({ ...card, subtasks: counts.get(card.id) ?? null }));
        } catch (err) {
            this.logger.warn(`Sub-tasks of ${cards.length} Tasks could not be counted: ${err}`);
            return cards;
        }
    }

    private async attachParents(
        userId: string,
        cards: TaskBoardCard[],
        input: TaskBoardInput,
        scope?: OwnershipScope,
    ): Promise<TaskBoardCard[]> {
        const parentIds = cards.flatMap((card) => card.parentTaskId ?? []);
        if (parentIds.length === 0) return cards;
        try {
            const ids = [...new Set(parentIds)];
            const names = await this.tasks.findNames(userId, ids, input.view, scope);
            return cards.map((card) => ({
                ...card,
                parent: names.get(card.parentTaskId ?? '') ?? null,
            }));
        } catch (err) {
            this.logger.warn(`Parents of ${parentIds.length} sub-tasks failed to load: ${err}`);
            return cards;
        }
    }

    /**
     * The recurring Tasks under the filters of the board. Only what says something about a
     * schedule narrows them: a template has no column, does not grow old and waits for nobody.
     */
    private async readRecurring(
        userId: string,
        filter: ListTasksFilter,
        input: TaskBoardInput,
        scope?: OwnershipScope,
    ): Promise<TaskBoardRecurring | null | undefined> {
        if (input.includeRecurring !== true) return undefined;
        const templates: ListTasksFilter = {
            ...filter,
            isRecurring: true,
            orderBy: 'nextOccurrence',
            limit: RECURRING_TASKS_MAX,
        };
        delete templates.parentTaskId;
        delete templates.rolledUpUnder;
        delete templates.terminalUpdatedSince;
        delete templates.waitingOnUserId;
        delete templates.stallCutoff;
        try {
            const { rows, total } = await this.tasks.list(userId, templates, {}, scope);
            return { total, tasks: await this.nameRecurring(rows, input.now ?? new Date()) };
        } catch (err) {
            this.logger.warn(`Recurring Tasks of the board failed to load: ${err}`);
            return null;
        }
    }

    private async nameRecurring(rows: Task[], now: Date): Promise<TaskBoardRecurringTask[]> {
        const states = new Map(rows.map((row) => [row.id, recurrenceState(row, now)]));
        const ended = rows.filter((row) => states.get(row.id) === 'ended');
        const lastOccurrences = await this.tasks.findLastOccurrences(ended.map((row) => row.id));
        return rows
            .map((row) =>
                toRecurringTask(
                    row,
                    states.get(row.id) ?? 'active',
                    lastOccurrences.get(row.id) ?? null,
                ),
            )
            .sort((a, b) => RECURRING_ORDER[a.state] - RECURRING_ORDER[b.state]);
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
            // As with the filter on: a sub-task that waits is counted, whatever its parent does.
            delete waiting.rolledUpUnder;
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
        this.narrowSubtasks(filter, input);
        if (input.includeTemplates !== true) filter.isRecurring = false;
        if (input.waitingOnYou === true) filter.waitingOnUserId = userId;
        return filter;
    }

    private narrowSubtasks(filter: ListTasksFilter, input: TaskBoardInput): void {
        if (input.includeSubtasks === true) return;
        if (input.includeSubtasks !== 'orphans') {
            filter.parentTaskId = 'none';
            return;
        }
        // What waits for the caller is never left to the card of the parent.
        if (input.waitingOnYou === true) return;
        const columns = taskBoardColumnsFor(input.layout ?? 'status', {
            includeCancelled: input.includeCancelled === true,
        });
        filter.rolledUpUnder = columns.flatMap((column) => this.statusesShown(column, input));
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
