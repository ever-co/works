'use client';

import { useCallback, useId, useMemo, useState, useTransition } from 'react';
import { HelpLink } from '@/components/help/HelpLink';
import { useTranslations } from 'next-intl';
import { usePathname, useSearchParams } from 'next/navigation';
import { TASK_BOARD_TERMINAL_WINDOW_ALL, type TaskBoardSort } from '@ever-works/contracts';
import { Link, useRouter } from '@/i18n/navigation';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import type {
    Task,
    TaskBoardQuery,
    TaskBoardResult,
    TaskStatus,
    TaskPriority,
} from '@/lib/api/tasks';
import type { TasksWithStatus } from '@/lib/api/scoped-tasks';
import type { TaskScopeRef } from '@/lib/api/tasks.shared';
import { getTaskBoardColumnAction } from '@/app/actions/tasks';
import {
    DEFAULT_SCOPED_BOARD_SORT,
    DEFAULT_TASKS_BOARD_DONE_WINDOW,
    parseTasksBoardDoneWindow,
    resolveTasksBoardDoneWindow,
    resolveTasksBoardSort,
    isTasksBoardSwitchOn,
    setTasksBoardSwitch,
    TASKS_BOARD_HIDDEN_PARAM,
    TASKS_BOARD_SUBTASKS_PARAM,
    TASKS_BOARD_TEMPLATES_PARAM,
    TASKS_BOARD_WAITING_PARAM,
    TASKS_BOARD_DONE_PARAM,
    TASKS_BOARD_DONE_WINDOWS,
    TASKS_BOARD_SORT_PARAM,
    tasksViewCookie,
    type TasksBoardDoneWindow,
    type TasksView,
} from '@/lib/tasks-view';
import { SCOPED_TASKS_STEP } from '@/lib/shown-rows';
import { NOT_KNOWN, PageListLoadFailed } from '@/components/common/ListLoadFailed';
import { ShowMoreRows } from '@/components/common/ShowMoreRows';
import { useTaskStatusFilter } from './use-task-status-filter';
import {
    TasksKanbanEmptyNotice,
    TasksKanbanErrorPanel,
    TasksKanbanSkeleton,
    TasksKanbanView,
} from './TasksKanbanView';
import { RecurringStrip, RecurringStripError } from './RecurringStrip';
import { TaskBoardWaitingCounter } from './TaskBoardWaitingCounter';
import { TaskScopeRowMenu } from './TaskScopeRowMenu';
import { TaskDeliveryChips } from './TaskDeliveryChips';
import { TaskHiddenChip } from './TaskFamilyChips';
import { EyeOff, LayoutGrid, ListTree, Table2, Kanban, type LucideIcon } from 'lucide-react';
import { markdownExcerpt } from '@/lib/markdown/markdown-excerpt';

const STATUS_TONES: Record<TaskStatus, string> = {
    backlog: 'bg-surface-secondary text-text-secondary dark:bg-white/6',
    todo: 'bg-info/10 text-info',
    in_progress: 'bg-warning/10 text-warning',
    in_review: 'bg-warning/10 text-warning',
    blocked: 'bg-danger/10 text-danger',
    done: 'bg-success/10 text-success',
    cancelled: 'bg-text-muted/10 text-text-muted',
};

const PRIORITY_TONES: Record<TaskPriority, string> = {
    p0: 'bg-danger/20 text-danger',
    p1: 'bg-danger/10 text-danger',
    p2: 'bg-warning/10 text-warning',
    p3: 'bg-surface-secondary text-text-secondary dark:bg-white/6',
    p4: 'bg-text-muted/10 text-text-muted',
};

const STATUS_DOT: Record<TaskStatus, string> = {
    backlog: 'bg-slate-400',
    todo: 'bg-info',
    in_progress: 'bg-warning',
    in_review: 'bg-violet-500',
    blocked: 'bg-danger',
    done: 'bg-success',
    cancelled: 'bg-text-muted',
};

// Labels are message keys under `dashboard.tasksPage`. The board tab keeps
// its long-standing "Kanban" label (`list.kanban`, already translated), so the
// control users know is unchanged.
const VIEW_TABS = [
    { key: 'cards', icon: LayoutGrid, labelKey: 'board.viewCards' },
    { key: 'table', icon: Table2, labelKey: 'board.viewTable' },
    { key: 'board', icon: Kanban, labelKey: 'list.kanban' },
] as const satisfies ReadonlyArray<{ key: TasksView; icon: LucideIcon; labelKey: string }>;

type ViewKey = TasksView;

// Both card orders stay one click away: priority is the board's improvement,
// recently updated is the order Task lists have always used.
const SORT_OPTIONS = [
    { key: 'priority', labelKey: 'board.sortPriority' },
    { key: 'updated', labelKey: 'board.sortUpdated' },
] as const satisfies ReadonlyArray<{ key: TaskBoardSort; labelKey: string }>;

// Pill names come from the already-translated `status.*` catalogue.
const STATUS_FILTERS: (TaskStatus | 'all')[] = [
    'all',
    'backlog',
    'todo',
    'in_progress',
    'in_review',
    'blocked',
    'done',
    'cancelled',
];

/**
 * What the `/tasks` page hands the list when it renders the board from the
 * server's column read.
 */
export interface TasksListBoardData {
    /** The board read, or `null` when it failed (the error panel renders). */
    result: TaskBoardResult | null;
    /** The query that produced it — reused verbatim to page one column. */
    query: TaskBoardQuery;
    /** A filter is active, so an empty board means "no matches", not "no Tasks". */
    filtersActive: boolean;
    /** `/tasks` with the same filters in the Table view — the error panel's way out. */
    tableHref: string;
}

/**
 * Everything somebody can choose about the `/tasks` board; all of it is in the
 * address. `hidden` works in the Cards and Table views too.
 */
interface BoardOptions {
    sort: TaskBoardSort;
    done: TasksBoardDoneWindow;
    /** Only the Tasks that wait for the person looking. */
    waiting: boolean;
    /** Every sub-task has a card of its own. */
    subtasks: boolean;
    /** The recurring Tasks stand in the columns too. */
    templates: boolean;
    /** The Tasks a trigger keeps off the board are shown too. */
    hidden: boolean;
}

function boardOptionsKey(options: BoardOptions): string {
    const { sort, done, waiting, subtasks, templates, hidden } = options;
    return [sort, done, waiting, subtasks, templates, hidden].join('|');
}

function rememberView(view: ViewKey) {
    try {
        document.cookie = tasksViewCookie(view, {
            secure: window.location.protocol === 'https:',
        });
    } catch {
        // Cookies unavailable — the URL still carries the view.
    }
}

export function TasksList({
    tasks,
    total = tasks.length,
    enableStatusFilter = true,
    withStatus = null,
    scope,
    view: serverView,
    board,
}: {
    tasks: Task[];
    /** Every Task of the list, when `tasks` holds only the first of them. */
    total?: number;
    enableStatusFilter?: boolean;
    /** The server's answer to the status in the address, when `tasks` cannot answer it alone. */
    withStatus?: TasksWithStatus | null;
    /**
     * Set only when this list IS a scope's tab. Turns on the per-row
     * "remove from this scope" action; omitted on the global /tasks page,
     * where a Task belongs to no list in particular and there would be
     * nothing to remove it from.
     */
    scope?: TaskScopeRef;
    /**
     * The view the server resolved from `?view=` or the remembered choice.
     * When set, the view switcher writes the URL (and remembers the choice)
     * instead of local state, so the page can fetch what the new view needs.
     * Omitted (the scoped lists): the switcher is local state, as before.
     */
    view?: ViewKey;
    /** The server's board read — present when the page resolved the board view. */
    board?: TasksListBoardData;
}) {
    const t = useTranslations('dashboard.tasksPage');
    const urlDriven = serverView !== undefined;
    const [localView, setLocalView] = useState<ViewKey>('cards');
    // URL-driven: the chosen tab presses at once while the page re-renders
    // with the data the new view needs. Remembered against the server view it
    // was chosen from, so it lapses by itself once any new server view lands.
    const [pending, setPending] = useState<{ from: ViewKey | undefined; to: ViewKey } | null>(null);
    const [, startViewTransition] = useTransition();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    // Board options — card order and how far back Done / Cancelled reach.
    // URL-driven (`/tasks`): read from `?sort=` / `?done=` (the board read
    // carries the values it was made with), written back to the URL so a
    // board link reproduces them. Scoped lists: local state, like the view.
    const [localSort, setLocalSort] = useState<TaskBoardSort>(DEFAULT_SCOPED_BOARD_SORT);
    const urlSort = resolveTasksBoardSort(
        board?.query.sort ?? searchParams?.get(TASKS_BOARD_SORT_PARAM),
    );
    const urlDone: TasksBoardDoneWindow =
        board?.query.terminalWindowDays !== undefined
            ? (parseTasksBoardDoneWindow(board.query.terminalWindowDays) ??
              DEFAULT_TASKS_BOARD_DONE_WINDOW)
            : resolveTasksBoardDoneWindow(searchParams?.get(TASKS_BOARD_DONE_PARAM));
    // Cards and Table have no board read to carry it, and the search is used there too.
    const isHiddenInAddress = isTasksBoardSwitchOn(searchParams?.get(TASKS_BOARD_HIDDEN_PARAM));
    const urlOptions: BoardOptions = {
        sort: urlSort,
        done: urlDone,
        waiting: board?.query.waitingOnYou === true,
        subtasks: board?.query.includeSubtasks === true,
        templates: board?.query.includeTemplates === true,
        hidden: board ? board.query.includeHidden === true : isHiddenInAddress,
    };
    const optionsKey = boardOptionsKey(urlOptions);
    const pageKey = `${serverView}|${optionsKey}`;
    const [pendingOptions, setPendingOptions] = useState<{
        from: string;
        options: BoardOptions;
    } | null>(null);
    const livePendingOptions =
        urlDriven && pendingOptions && pendingOptions.from === pageKey
            ? pendingOptions.options
            : null;
    // Reset leads back to the address of the choice, where it must not wait once more.
    if (pendingOptions && !livePendingOptions) setPendingOptions(null);
    const boardOptions = livePendingOptions ?? urlOptions;
    const sort: TaskBoardSort = urlDriven ? boardOptions.sort : localSort;
    const doneWindow = boardOptions.done;
    const waitingOnly = boardOptions.waiting;

    const pendingView = pending && pending.from === serverView ? pending.to : null;
    const view: ViewKey = urlDriven ? (pendingView ?? serverView) : localView;
    // Between a click and the server render that carries the new data: a
    // new view, or the board read again under a new order or window.
    const awaitingData =
        urlDriven &&
        ((pendingView !== null && pendingView !== serverView) || livePendingOptions !== null);

    /**
     * The option just chosen, and any earlier choice whose navigation has not
     * landed yet, so a quick second click never drops the first from the URL.
     */
    const writeOptions = (
        params: URLSearchParams,
        next: Partial<BoardOptions>,
        chosen: BoardOptions,
    ) => {
        setTasksBoardSwitch(params, TASKS_BOARD_HIDDEN_PARAM, chosen.hidden);
        if (view !== 'board') return;
        if (next.sort || chosen.sort !== urlSort) {
            params.set(TASKS_BOARD_SORT_PARAM, chosen.sort);
        }
        if (next.done !== undefined || chosen.done !== urlDone) {
            params.set(TASKS_BOARD_DONE_PARAM, String(chosen.done));
        }
        setTasksBoardSwitch(params, TASKS_BOARD_WAITING_PARAM, chosen.waiting);
        setTasksBoardSwitch(params, TASKS_BOARD_SUBTASKS_PARAM, chosen.subtasks);
        setTasksBoardSwitch(params, TASKS_BOARD_TEMPLATES_PARAM, chosen.templates);
    };

    const selectBoardOptions = (next: Partial<BoardOptions>) => {
        if (!urlDriven) {
            if (next.sort) setLocalSort(next.sort);
            return;
        }
        const chosen = { ...boardOptions, ...next };
        const chosenKey = boardOptionsKey(chosen);
        if (chosenKey === boardOptionsKey(boardOptions)) return;
        const isBackToUrl = chosenKey === optionsKey;
        setPendingOptions(isBackToUrl ? null : { from: pageKey, options: chosen });
        const params = new URLSearchParams(searchParams?.toString() ?? '');
        params.set('view', view);
        writeOptions(params, next, chosen);
        // The list is another one now, so its third page would be a different third page.
        if (view !== 'board') params.delete('offset');
        startViewTransition(() => {
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
        });
    };

    const selectView = (next: ViewKey) => {
        if (!urlDriven) {
            setLocalView(next);
            return;
        }
        rememberView(next);
        if (next === serverView) {
            setPending(null);
            return;
        }
        setPending({ from: serverView, to: next });
        const params = new URLSearchParams(searchParams?.toString() ?? '');
        params.set('view', next);
        if (livePendingOptions) writeOptions(params, {}, livePendingOptions);
        // Offset paging belongs to the list views; the board pages per column.
        params.delete('offset');
        // Cards and Table cannot apply it, so the link must not claim it.
        if (next !== 'board') params.delete(TASKS_BOARD_WAITING_PARAM);
        startViewTransition(() => {
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
        });
    };

    const serverBoard = urlDriven && serverView === 'board' && board !== undefined;
    const boardResult = board?.result ?? null;
    const boardTasks = useMemo(
        () => (boardResult ? boardResult.columns.flatMap((column) => column.cards) : []),
        [boardResult],
    );
    const boardTotals = useMemo(
        () =>
            boardResult
                ? (Object.fromEntries(
                      boardResult.columns.map((column) => [column.key, column.total]),
                  ) as Partial<Record<TaskStatus, number>>)
                : undefined,
        [boardResult],
    );
    const boardFailedStatuses = useMemo(
        () =>
            boardResult
                ? (boardResult.columns
                      .filter((column) => column.failed)
                      .map((column) => column.key) as TaskStatus[])
                : [],
        [boardResult],
    );
    const waitingAtLoad = boardResult?.counters?.waitingOnYou ?? null;
    const [waitingMoved, setWaitingMoved] = useState({ on: boardResult, by: 0 });
    const waitingMovedBy = waitingMoved.on === boardResult ? waitingMoved.by : 0;
    const waitingCount =
        waitingAtLoad === null ? null : Math.max(0, waitingAtLoad + waitingMovedBy);
    const onWaitingMoved = useCallback(
        (by: number) =>
            setWaitingMoved((known) => {
                const before = known.on === boardResult ? known.by : 0;
                return { on: boardResult, by: before + by };
            }),
        [boardResult],
    );
    const boardGrandTotal = boardResult
        ? boardResult.columns.reduce((sum, column) => sum + column.total, 0)
        : 0;
    // A column that failed to load counts as 0: only a complete read can say that nothing waits.
    const boardIsComplete = boardFailedStatuses.length === 0;
    const nothingWaits = waitingOnly && boardIsComplete && boardGrandTotal === 0;
    const recurring = boardResult?.recurring;
    // Recurring Tasks are Tasks too, and `null` means that nobody knows whether there are any.
    const mayHaveRecurring = recurring === null || (recurring?.total ?? 0) > 0;
    const boardQuery = board?.query;
    const loadBoardColumn = useCallback(
        async (status: TaskStatus, offset: number) => {
            if (!boardQuery) return null;
            const page = await getTaskBoardColumnAction(boardQuery, status, offset);
            return page.ok ? { total: page.column.total, cards: page.column.cards } : null;
        },
        [boardQuery],
    );

    const {
        statusFilter,
        selectStatus,
        rows: rowsWithStatus,
        answer: statusAnswer,
        isLoading: isLoadingStatus,
    } = useTaskStatusFilter({ tasks, total, withStatus, isInAddress: scope !== undefined });
    const filtered = enableStatusFilter ? rowsWithStatus : tasks;

    const hasStatusFilter = view !== 'board' && enableStatusFilter;
    const isFiltered = hasStatusFilter && statusFilter !== 'all';
    let countText = String(tasks.length);
    if (hasStatusFilter) {
        countText = isolateLeftToRight(`${filtered.length} / ${tasks.length}`);
    }
    const hasMoreTasks = total > tasks.length;
    if (hasMoreTasks && !isFiltered) {
        countText = isolateLeftToRight(`${tasks.length} / ${total}`);
    }
    const statusFailed = isFiltered && statusAnswer?.tasks === null;
    if (isFiltered && statusAnswer) {
        const withThisStatus = statusFailed ? NOT_KNOWN : statusAnswer.total;
        countText = isolateLeftToRight(`${withThisStatus} / ${total}`);
    }

    let emptyText = t('empty.title');
    if (statusFilter !== 'all') {
        const status = t(`status.${statusFilter}`);
        emptyText = `${t('empty.title')} (${status})`;
        // The Tasks that are not loaded can have this status.
        if (hasMoreTasks) {
            emptyText = t('empty.noneLoaded', { status, count: tasks.length });
        }
        if (statusAnswer) {
            emptyText = t('empty.noneWithStatus', { status });
        }
    }

    // The end of a tab's list: of the Tasks with the chosen status, or of all of them.
    const listEnd =
        isFiltered && statusAnswer
            ? { loaded: filtered.length, total: statusAnswer.total }
            : { loaded: tasks.length, total };
    const hasListEnd = scope !== undefined && listEnd.loaded < listEnd.total && !statusFailed;

    const hiddenSwitch = urlDriven && (
        <BoardSwitch
            icon={EyeOff}
            name={t('boardHidden.show')}
            title={t('boardHidden.showTitle')}
            testId="task-board-hidden"
            isOn={boardOptions.hidden}
            onToggle={() => selectBoardOptions({ hidden: !boardOptions.hidden })}
        />
    );

    return (
        <div className="space-y-4">
            {/* ── Toolbar ─────────────────────────────────────────────────── */}
            <div className="flex flex-col gap-3 @sm/main:flex-row @sm/main:items-center @sm/main:justify-between">
                {/* View mode segmented control */}
                <div className="flex items-center gap-0.5 rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark p-0.5 self-start">
                    {VIEW_TABS.map(({ key, icon: Icon, labelKey }) => {
                        const label = t(labelKey);
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => selectView(key)}
                                aria-pressed={view === key}
                                title={label}
                                className={cn(
                                    'flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all duration-150',
                                    view === key
                                        ? 'bg-card dark:bg-card-primary-dark text-text dark:text-text-dark shadow-sm'
                                        : 'text-text-muted dark:text-text-muted-dark hover:text-text-secondary dark:hover:text-text-secondary-dark',
                                )}
                            >
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="hidden @xs/main:inline">{label}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Count badge — the board counts every Task on it (true
                    totals when the server read it), so only the list-level
                    filter ratio is meaningful in cards/table. */}
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium border border-border dark:border-border-dark text-text-muted dark:text-text-muted-dark bg-card dark:bg-card-primary-dark self-start @sm/main:self-auto">
                    {view === 'board' && serverBoard ? boardGrandTotal : countText}
                </span>
            </div>

            {/* ── Status filter pills ──────────────────────────────────────── */}
            {/* Hidden on the board — the columns already group by status, so
                the pills would just empty most columns when one is selected. */}
            {view !== 'board' && enableStatusFilter && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {STATUS_FILTERS.map((key) => {
                        const isActive = statusFilter === key;
                        const label = key === 'all' ? t('list.filter.all') : t(`status.${key}`);
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => selectStatus(key)}
                                aria-pressed={isActive}
                                className={cn(
                                    'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border whitespace-nowrap transition-colors shrink-0',
                                    isActive
                                        ? 'border-border dark:border-border-dark bg-white dark:bg-card-primary-dark text-text dark:text-text-dark shadow-sm'
                                        : 'border-border/60 dark:border-border-dark/60 text-text-muted dark:text-text-muted-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark hover:text-text dark:hover:text-text-dark',
                                )}
                            >
                                {key !== 'all' && (
                                    <span
                                        className={cn(
                                            'w-1.5 h-1.5 rounded-full shrink-0',
                                            STATUS_DOT[key as TaskStatus],
                                        )}
                                    />
                                )}
                                {label}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* ── Board options ───────────────────────────────────────────── */}
            {/* Card order on every board; how far back Done / Cancelled reach
                only where the server windows them (the `/tasks` board — a
                scoped list already holds every Task it was handed). */}
            {view === 'board' && (
                <div
                    data-testid="task-board-options"
                    className="flex flex-wrap items-center gap-x-4 gap-y-2"
                >
                    <BoardOptionGroup
                        label={t('board.sortLabel')}
                        testId="task-board-sort"
                        value={sort}
                        onSelect={(next) => selectBoardOptions({ sort: next })}
                        options={SORT_OPTIONS.map(({ key, labelKey }) => ({
                            value: key,
                            label: t(labelKey),
                            title: t('board.sortTooltip', { sort: key }),
                        }))}
                    />
                    {urlDriven && (
                        <BoardOptionGroup
                            label={t('board.doneWindowLabel')}
                            testId="task-board-done-window"
                            value={doneWindow}
                            onSelect={(next) => selectBoardOptions({ done: next })}
                            options={TASKS_BOARD_DONE_WINDOWS.map((window) => ({
                                value: window,
                                label:
                                    window === TASK_BOARD_TERMINAL_WINDOW_ALL
                                        ? t('board.terminalWindowAll')
                                        : t('board.doneWindowDays', { days: window }),
                            }))}
                        />
                    )}
                    {boardResult?.counters && (
                        <TaskBoardWaitingCounter
                            count={waitingCount}
                            active={waitingOnly}
                            onToggle={() => selectBoardOptions({ waiting: !waitingOnly })}
                        />
                    )}
                    {urlDriven && (
                        <BoardSwitch
                            icon={ListTree}
                            name={t('boardSubtasks.show')}
                            title={t('boardSubtasks.showTitle')}
                            testId="task-board-subtasks"
                            isOn={boardOptions.subtasks}
                            onToggle={() =>
                                selectBoardOptions({ subtasks: !boardOptions.subtasks })
                            }
                        />
                    )}
                    {hiddenSwitch}
                </div>
            )}
            {view !== 'board' && hiddenSwitch}
            {view === 'board' && recurring && (
                <RecurringStrip
                    recurring={recurring}
                    asCards={boardOptions.templates}
                    onAsCardsChange={(templates) => selectBoardOptions({ templates })}
                />
            )}
            {view === 'board' && recurring === null && <RecurringStripError />}

            {/* ── Content ─────────────────────────────────────────────────── */}
            {awaitingData ? (
                view === 'board' ? (
                    <TasksKanbanSkeleton />
                ) : (
                    <div
                        aria-busy="true"
                        className="h-40 rounded-xl border border-border/60 dark:border-border-dark/60 bg-surface-secondary/40 dark:bg-surface-secondary-dark/30 animate-pulse"
                    />
                )
            ) : view === 'board' && serverBoard ? (
                boardResult ? (
                    <div className="space-y-4">
                        {boardGrandTotal === 0 && !board.filtersActive && !mayHaveRecurring && (
                            <TasksKanbanEmptyNotice />
                        )}
                        {nothingWaits && (
                            <p
                                role="status"
                                className="text-xs text-text-muted dark:text-text-muted-dark"
                            >
                                {t('board.waitingNone')}
                            </p>
                        )}
                        <TasksKanbanView
                            tasks={boardTasks}
                            totals={boardTotals}
                            failedStatuses={boardFailedStatuses}
                            terminalWindowDays={boardResult.terminalWindowDays}
                            sort={sort}
                            pageSize={boardResult.columnLimit}
                            loadColumn={loadBoardColumn}
                            view={board.query.view}
                            onWaitingMoved={onWaitingMoved}
                        />
                    </div>
                ) : (
                    <TasksKanbanErrorPanel tableHref={board.tableHref} />
                )
            ) : view === 'board' ? (
                // A plain list handed to the board — its own columns are the
                // status filter. The list-level `statusFilter` only governs
                // cards/table.
                <TasksKanbanView tasks={tasks} sort={sort} />
            ) : statusFailed ? (
                <PageListLoadFailed list="tasks" />
            ) : filtered.length === 0 ? (
                <div
                    aria-busy={isLoadingStatus}
                    className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-8 text-center"
                >
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">{emptyText}</p>
                    <HelpLink
                        target="tasks#creating-a-task"
                        variant="emptyState"
                        className="mt-3"
                    />
                </div>
            ) : view === 'cards' ? (
                <div
                    aria-busy={isLoadingStatus}
                    className={cn(
                        'grid grid-cols-1 @lg/main:grid-cols-2 @3xl/main:grid-cols-3 gap-4',
                        isLoadingStatus && 'opacity-60',
                    )}
                >
                    {filtered.map((t) => (
                        <TaskCard key={t.id} task={t} scope={scope} />
                    ))}
                </div>
            ) : (
                <div aria-busy={isLoadingStatus} className={cn(isLoadingStatus && 'opacity-60')}>
                    <TaskTable tasks={filtered} scope={scope} />
                </div>
            )}
            {hasListEnd && (
                <ShowMoreRows
                    of="tasks"
                    loaded={listEnd.loaded}
                    total={listEnd.total}
                    step={SCOPED_TASKS_STEP}
                />
            )}
        </div>
    );
}

/** One choice about what the list shows, on or off. */
function BoardSwitch({
    icon: Icon,
    name,
    title,
    testId,
    isOn,
    onToggle,
}: {
    icon: LucideIcon;
    name: string;
    title: string;
    testId: string;
    isOn: boolean;
    onToggle: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-pressed={isOn}
            title={title}
            data-testid={testId}
            className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium transition-colors dark:border-border-dark',
                isOn
                    ? 'bg-card text-text shadow-sm dark:bg-card-primary-dark dark:text-text-dark'
                    : 'bg-surface text-text-muted hover:text-text-secondary dark:bg-surface-dark dark:text-text-muted-dark dark:hover:text-text-secondary-dark',
            )}
        >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {name}
        </button>
    );
}

/**
 * One board option as a segmented control: a visible label naming the
 * group, and one pressed button per choice (the same shape as the view
 * switcher, so the toolbar reads as one set of controls).
 */
function BoardOptionGroup<T extends string | number>({
    label,
    testId,
    value,
    options,
    onSelect,
}: {
    label: string;
    testId: string;
    value: T;
    options: ReadonlyArray<{ value: T; label: string; title?: string }>;
    onSelect: (value: T) => void;
}) {
    const labelId = useId();
    return (
        <div
            role="group"
            aria-labelledby={labelId}
            data-testid={testId}
            className="flex items-center gap-2"
        >
            <span id={labelId} className="text-xs text-text-muted dark:text-text-muted-dark">
                {label}
            </span>
            <div className="flex items-center gap-0.5 rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark p-0.5">
                {options.map((option) => (
                    <button
                        key={String(option.value)}
                        type="button"
                        onClick={() => onSelect(option.value)}
                        aria-pressed={value === option.value}
                        data-value={String(option.value)}
                        title={option.title}
                        className={cn(
                            'px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-all duration-150',
                            value === option.value
                                ? 'bg-card dark:bg-card-primary-dark text-text dark:text-text-dark shadow-sm'
                                : 'text-text-muted dark:text-text-muted-dark hover:text-text-secondary dark:hover:text-text-secondary-dark',
                        )}
                    >
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

function TaskCard({ task, scope }: { task: Task; scope?: TaskScopeRef }) {
    const t = useTranslations('dashboard.tasksPage');
    const card = (
        <Link
            href={ROUTES.DASHBOARD_TASK(task.id)}
            className="block rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 hover:border-border transition-colors"
        >
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-text-muted">
                <span>{task.slug}</span>
                <span
                    className={`uppercase tracking-wide px-1.5 py-0.5 rounded ${PRIORITY_TONES[task.priority]}`}
                >
                    {task.priority}
                </span>
            </div>
            <h3
                dir="auto"
                className="text-sm font-semibold text-text dark:text-text-dark mt-2 truncate"
            >
                {task.title}
            </h3>
            {task.description ? (
                <p
                    dir="auto"
                    className="text-xs text-text-muted dark:text-text-muted-dark mt-1 line-clamp-2"
                >
                    {markdownExcerpt(task.description)}
                </p>
            ) : (
                <p className="text-xs text-text-muted dark:text-text-muted-dark mt-1 italic">
                    {t('list.noDescription')}
                </p>
            )}
            <div className="flex items-center gap-2 mt-3 flex-wrap">
                <span
                    className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${STATUS_TONES[task.status]}`}
                >
                    {t(`status.${task.status}`)}
                </span>
                {/* APW-08 T27 — the delivery chip (the card is one link, so no nested link). */}
                {task.delivery && <TaskDeliveryChips delivery={task.delivery} linkLive={false} />}
                <TaskHiddenChip task={task} />
                {(task.labels ?? []).slice(0, 3).map((label) => (
                    <span
                        key={label}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary"
                    >
                        {label}
                    </span>
                ))}
            </div>
        </Link>
    );

    if (!scope) return card;

    // The overflow menu is a SIBLING of the card link, never a child:
    // a <button> nested inside an <a> is invalid HTML and opening the
    // menu would navigate too. Bottom-right because the top-right corner
    // is already the priority badge.
    return (
        <div className="relative">
            {card}
            <TaskScopeRowMenu
                taskId={task.id}
                taskTitle={task.title}
                scopeKey={scope.key}
                scopeId={scope.id}
                className="absolute bottom-3 end-3"
            />
        </div>
    );
}

function TaskTable({ tasks, scope }: { tasks: Task[]; scope?: TaskScopeRef }) {
    const t = useTranslations('dashboard.tasksPage.scopedSection');
    const tStatus = useTranslations('dashboard.tasksPage.status');
    const dateTimeText = useDateTimeText();
    return (
        <div className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-surface-secondary/50 dark:bg-surface-secondary-dark/50 text-xs text-text-secondary">
                    <tr>
                        <th className="text-start px-4 py-2.5 font-medium">{t('columns.slug')}</th>
                        <th className="text-start px-4 py-2.5 font-medium">{t('columns.title')}</th>
                        <th className="text-start px-4 py-2.5 font-medium">
                            {t('columns.status')}
                        </th>
                        <th className="text-start px-4 py-2.5 font-medium">
                            {t('columns.priority')}
                        </th>
                        <th className="text-start px-4 py-2.5 font-medium">
                            {t('columns.updated')}
                        </th>
                        {scope && (
                            <th className="px-4 py-2.5 font-medium w-10">
                                <span className="sr-only">{t('rowMenuColumn')}</span>
                            </th>
                        )}
                    </tr>
                </thead>
                <tbody className="divide-y divide-border/60 dark:divide-border-dark/60">
                    {tasks.map((t) => (
                        <tr
                            key={t.id}
                            className="hover:bg-surface-secondary/30 dark:hover:bg-surface-secondary-dark/20 transition-colors"
                        >
                            <td className="px-4 py-2.5 font-mono text-xs text-text-muted">
                                {t.slug}
                            </td>
                            <td className="px-4 py-2.5">
                                <Link
                                    href={ROUTES.DASHBOARD_TASK(t.id)}
                                    className="text-text dark:text-text-dark hover:text-primary transition-colors"
                                >
                                    {t.title}
                                </Link>
                            </td>
                            <td className="px-4 py-2.5">
                                <span
                                    className={cn(
                                        'inline-flex items-center gap-1 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded',
                                        STATUS_TONES[t.status],
                                    )}
                                >
                                    <span
                                        className={cn(
                                            'w-1.5 h-1.5 rounded-full shrink-0',
                                            STATUS_DOT[t.status],
                                        )}
                                    />
                                    {tStatus(t.status)}
                                </span>
                                {t.delivery && (
                                    <TaskDeliveryChips delivery={t.delivery} className="ms-1.5" />
                                )}
                                {t.hiddenFromBoard && (
                                    <span className="ms-1.5">
                                        <TaskHiddenChip task={t} />
                                    </span>
                                )}
                            </td>
                            <td className="px-4 py-2.5">
                                <span
                                    className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${PRIORITY_TONES[t.priority]}`}
                                >
                                    {t.priority}
                                </span>
                            </td>
                            <td className="px-4 py-2.5 text-xs text-text-muted">
                                {dateTimeText(t.updatedAt, SHORT_DATE)}
                            </td>
                            {scope && (
                                <td className="px-4 py-2.5">
                                    <TaskScopeRowMenu
                                        taskId={t.id}
                                        taskTitle={t.title}
                                        scopeKey={scope.key}
                                        scopeId={scope.id}
                                    />
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
