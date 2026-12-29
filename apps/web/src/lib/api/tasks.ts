import 'server-only';
import type {
    ConversationMentionCandidate,
    AgentEscalationDto,
    DecisionConflictReportDto,
    GateStatus,
    RecordListView,
    TaskAcceptanceCheck,
    TaskBoardSort,
    TaskBoardTerminalWindow,
    TaskCostView,
    TaskDeliveryEmbed,
    TaskDeliveryFixTaskResponse,
    TaskDeliveryFollowUpResponse,
    TaskDeliveryState,
    TaskDeliveryStateFilter,
    TaskDeliveryView,
    TaskExtraRepo,
} from '@ever-works/contracts';
import { ApiResponseError, serverFetch, serverMutation } from './server-api';

export type TaskStatus =
    'backlog' | 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done' | 'cancelled';

export type TaskPriority = 'p0' | 'p1' | 'p2' | 'p3' | 'p4';
export type TaskActorType = 'user' | 'agent';

/**
 * EW-P1-2 — who created a Task or wrote a chat message. `'integration'` is an
 * integration key (e.g. Ever Gauzy) writing without acting as a user; the
 * actor id is then the key id.
 */
export type TaskAuthorType = TaskActorType | 'integration';

/** Wave 2 M7 — per-Task isolation override ('on'/'off'; null = inherit
 *  the Work-level `taskIsolation` setting). */
export type TaskIsolationMode = 'on' | 'off';

/** Wave 2 M7 — lifecycle of the Task's isolated branch. */
export type TaskBranchState =
    'created' | 'pushed' | 'pr-open' | 'conflict' | 'merged' | 'discarded' | 'cleaned';

/** Kanban run cockpit (Wave 2) — AgentRun lifecycle mirrored on the board. */
export type TaskRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

/**
 * Kanban run cockpit (Wave 2) — compact latest-run embed attached to
 * list rows when `includeRun=true` is requested. `currentActivity` is
 * plain text by contract — never render it as markup.
 */
export interface TaskRun {
    id: string;
    status: TaskRunStatus;
    currentActivity: string | null;
    totalTokens: number | null;
    /**
     * Cost telemetry (Wave 4 M7) - settled run cost in integer cents.
     * Optional so a response from an older API (which does not send it)
     * still type-checks; the chip simply renders no cost.
     */
    costCents?: number | null;
    changedFilesCount: number | null;
    startedAt: string | null;
    /** Quality gates (Wave 3 M6) — latest-run gate verdict for the board
     *  chip. `null`/absent = the run has no gate verdict. */
    gateStatus?: GateStatus | null;
    /** The run stopped on a question to a person; its `status` then reads `completed`. */
    awaitingInput?: boolean;
}

/** What waits for the person looking at a Task: how many open decisions, and the oldest one. */
export interface TaskOpenDecisions {
    count: number;
    /** The Inbox item that has waited longest. */
    firstId: string;
}

// ── PR insights (kanban M5 / M6) ──────────────────────────────────

/** Rolled-up CI verdict for the PR head, as the board's dot renders it. */
export type TaskCiState = 'passing' | 'failing' | 'pending' | 'unknown';

/**
 * PR lifecycle as last observed from the git provider. `not_found`: the provider answered "not
 * found" for the pull request (deleted, or no longer visible to the connection).
 */
export type TaskPrState = 'open' | 'draft' | 'closed' | 'merged' | 'not_found';

/** One CI check on the PR head. All strings are PLAIN TEXT by contract. */
export interface TaskPrCheck {
    name: string;
    status: string;
    conclusion?: string | null;
    detailsUrl?: string;
}

export interface TaskPrStatus {
    taskId: string;
    prNumber: number | null;
    prUrl: string | null;
    prState: TaskPrState | null;
    ciState: TaskCiState | null;
    ciCheckedAt: string | null;
    checks: TaskPrCheck[];
    /** True when this came from the server cache with no provider call. */
    cached: boolean;
}

export interface TaskDiffFile {
    path: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
    /** The server dropped this file's patch to honour the byte budget. */
    patchOmitted?: boolean;
}

export interface TaskDiff {
    taskId: string;
    source: 'pull-request' | 'compare';
    prNumber: number | null;
    prUrl: string | null;
    branchRef: string | null;
    baseRef: string | null;
    diff: {
        files: TaskDiffFile[];
        truncated: boolean;
        totalFiles: number;
        totalAdditions: number;
        totalDeletions: number;
        patchBytes: number;
    };
}

// ── Board dispatch (kanban M3 / M4) ───────────────────────────────

// The dispatch sentinels and the picker row shape are consumed by a
// `'use client'` component, so they live in a `server-only`-free module
// (`tasks.shared.ts`). Re-exported here so server-side callers keep one
// import site.
export {
    RUN_ALREADY_IN_FLIGHT,
    RUN_AGENT_AMBIGUOUS,
    RUN_NO_AGENT,
    RUN_AGENT_NOT_FOUND,
    type RunCandidateAgent,
    type TaskAssignCandidate,
    type TaskScopeKey,
    type TaskScopeRef,
} from './tasks.shared';
import type { RunCandidateAgent } from './tasks.shared';

export interface RunTaskResult {
    taskId: string;
    agentId: string;
    runId: string | null;
    dispatched: boolean;
    parked: boolean;
    queuedReason?: string;
    error?: string;
}

export type RunBatchItemResult =
    | { taskId: string; ok: true; run: RunTaskResult }
    | { taskId: string; ok: false; error: { code: string; message: string } };

/** A recorded send-back. `run` is there only when a new run was asked for with it. */
export interface TaskRejection {
    id: string;
    taskId: string;
    source: string;
    createdAt: string;
    run?: RunBatchItemResult | null;
}

/**
 * Hand mirror of `TaskLinkedPullRequest` in `@ever-works/agent`
 * (`entities/task.entity.ts`), which apps/web cannot import: the API returns
 * the Task entity as-is, so keep the two in step.
 */
export interface TaskLinkedPullRequest {
    repositoryId: string;
    branch: string;
    baseRef: string | null;
    headSha: string | null;
    prNumber: number | null;
    prUrl: string | null;
    state: 'pushed' | 'pr-open' | 'failed';
    error?: string | null;
    /**
     * APW-08 — `failed` because an App Work's change rules refused the pushed
     * branch (`error` holds the reason, naming the rule and the paths), with
     * the pull request (when there is one) STILL OPEN and now carrying the
     * refused change. The next run the rules allow clears it.
     */
    refusedByGuard?: boolean;
    updatedAt: string;
}

export interface Task {
    id: string;
    userId: string;
    /** `null` for a personal Task. */
    organizationId?: string | null;
    slug: string;
    title: string;
    description: string | null;
    status: TaskStatus;
    previousStatus: TaskStatus | null;
    priority: TaskPriority;
    labels: string[] | null;
    missionId: string | null;
    ideaId: string | null;
    workId: string | null;
    /**
     * The Agent this Task is filed under — one of the owner columns, and
     * the second step of run-agent resolution (assignees → this →
     * the Work default). Assigning it is what makes "Run" on Task detail
     * dispatch without asking which Agent to use.
     */
    agentId: string | null;
    /**
     * The remaining two owner columns. Present on every API response and
     * part of the tuple a sub-task must agree with its parent on, so the
     * client type must carry them — a create that silently omits an owner
     * the parent has is rejected with a scope-mismatch 400.
     */
    teamId: string | null;
    goalId: string | null;
    parentTaskId: string | null;
    createdByType: TaskAuthorType;
    createdById: string;
    requireAllApprovers: boolean;
    startedAt: string | null;
    completedAt: string | null;
    isRecurring: boolean;
    /** A trigger made this Task and keeps it off the board. */
    hiddenFromBoard?: boolean;
    recurrenceRule: string | null;
    /** Alternative recurring cadence — 5-field cron (XOR with recurrenceRule). */
    recurrenceCron?: string | null;
    recurrenceTimezone: string | null;
    nextOccurrenceAt: string | null;
    recurrenceEndsAt: string | null;
    recurrenceMaxOccurrences: number | null;
    recurrenceOccurredCount: number;
    /**
     * Recurring Tasks overlap limit — at most this many instances of the template may be open at
     * once; a scheduled fire at the limit is skipped. `null` = no limit. Older API responses omit it.
     */
    recurrenceMaxOpenInstances?: number | null;
    /** When the latest scheduled fire was skipped by that limit (cleared by the next spawn). */
    recurrenceSkippedAt?: string | null;
    /** Set while the recurring template is paused. Its cadence is kept, so `nextOccurrenceAt` stays. */
    recurrencePausedAt?: string | null;
    /** Set when the platform paused it after too many failures in a row, not a person. */
    recurrenceAutoPausedAt?: string | null;
    recurrenceFailureStreak?: number;
    /** Why the latest failed run of the template failed, without credentials. */
    recurrenceLastError?: string | null;
    parentRecurringTaskId: string | null;
    /** Schedule mode "Scheduled" — run once at this instant. */
    scheduledAt?: string | null;
    /** EW-P2-3 — planning dates (ISO) + estimate in whole minutes. */
    dueAt?: string | null;
    startAt?: string | null;
    estimateMinutes?: number | null;
    /** Set once the dispatcher claimed + fired the one-shot. */
    scheduleClaimedAt?: string | null;
    // Wave 2 M7 — worktree-per-Task isolation surface. All null when the
    // Task runs without an isolated branch.
    isolationMode: TaskIsolationMode | null;
    branchRef: string | null;
    branchState: TaskBranchState | null;
    baseSha: string | null;
    prNumber: number | null;
    prUrl: string | null;
    /**
     * Multi-repo Task workspaces: the non-primary repositories a fleet run
     * pushed for this Task, one entry per repository (the primary stays in
     * `branchRef` / `prNumber` / `prUrl`). Absent or null = single repository.
     */
    linkedPullRequests?: TaskLinkedPullRequest[] | null;
    /** Multi-repo: repositories this Task spans besides its Work's (registry connections). */
    extraRepos?: TaskExtraRepo[] | null;
    conflictPaths: string[] | null;
    /**
     * APW-08 — why an App Work's change guard blocked the PRIMARY branch: its
     * rules refused a change that reached it, or a run reported pushing a
     * branch that is not the Task's (the Task thread's refusal message,
     * capped). The refusal leaves `branchState` as it was, so this is what
     * tells the branch panel and the board's pull-request pill that a
     * `pr-open` pull request is not a healthy one (`activeGuardRefusal`).
     * Absent or null = nothing refused; cleared by a later allowed push or a
     * discard.
     */
    branchGuardRefusal?: string | null;
    // PR insights (kanban M5) — cached PR/CI verdict, refreshed by the
    // `task-pr-status-sync` cron. All null until the Task opens a PR.
    prState?: TaskPrState | null;
    ciState?: TaskCiState | null;
    ciCheckedAt?: string | null;
    prChecks?: TaskPrCheck[] | null;
    // Kanban run cockpit (Wave 2) — latest-run denorm columns + the
    // opt-in `run` embed (present only on `includeRun=true` responses).
    latestRunId?: string | null;
    latestRunStatus?: TaskRunStatus | null;
    run?: TaskRun | null;
    // Quality gates (Wave 3 M6) — acceptance checks declared on this Task.
    // `null` = inherit the Work's `checkDefaults` untouched.
    acceptanceChecks?: TaskAcceptanceCheck[] | null;
    /** Gate-attempt budget; `null` = inherit the Work default. */
    maxGateAttempts?: number | null;
    /**
     * APW-08 — where a merged App Work change stands (`merged` → … → `live`); null / absent for
     * a Task the delivery chain does not track.
     */
    deliveryState?: TaskDeliveryState | null;
    /**
     * APW-08 T24 — the board chip's inputs, present only on `includeDelivery=true` list rows;
     * `null` for an untracked Task.
     */
    delivery?: TaskDeliveryEmbed | null;
    /**
     * The caller's own open decisions on this Task, on board cards and `includeDecisions=true`
     * list rows. `null` = nothing waits; absent = not asked for, or it could not be read.
     */
    openDecisions?: TaskOpenDecisions | null;
    /** Board cards only: the direct sub-tasks the reader may see. `null` = it has none. */
    subtasks?: { done: number; total: number } | null;
    /** Board cards only: the Task this one is a sub-task of. `null` = none the reader may see. */
    parent?: { id: string; slug: string; title: string } | null;
    createdAt: string;
    updatedAt: string;
}

export interface ListTasksQuery {
    /**
     * Record visibility (EW-P1-3) list tab, sent as `view`: `mine` (default — omitted),
     * `shared` or `organization`.
     */
    view?: RecordListView;
    status?: TaskStatus | TaskStatus[];
    priority?: TaskPriority | TaskPriority[];
    missionId?: string;
    ideaId?: string;
    workId?: string;
    parentTaskId?: string;
    label?: string;
    search?: string;
    limit?: number;
    offset?: number;
    /** Kanban run cockpit (Wave 2) — embed each row's latest AgentRun. */
    includeRun?: boolean;
    /** Also the Tasks a trigger keeps off the board. */
    includeHidden?: boolean;
    /**
     * APW-08 T24 — the App Work Tasks tab's Delivery filter: delivery states and/or `waiting`
     * (not merged yet), OR-ed.
     */
    deliveryState?: TaskDeliveryStateFilter | readonly TaskDeliveryStateFilter[];
    /** APW-08 T24 — attach each row's `delivery` (the board chips' inputs). */
    includeDelivery?: boolean;
    /** Attach each row's `openDecisions` (the board's "Waiting for you" chip). */
    includeDecisions?: boolean;
    /** Row order: `updatedAt` (the API default — omitted) or `createdAt` (newest first). */
    orderBy?: 'updatedAt' | 'createdAt';
    /** Only Tasks this Agent takes part in: as assignee, reviewer, approver or own Agent. */
    involvedAgentId?: string;
}

function buildQuery(q: ListTasksQuery = {}): string {
    const params = new URLSearchParams();
    if (q.status) params.set('status', Array.isArray(q.status) ? q.status.join(',') : q.status);
    if (q.priority)
        params.set('priority', Array.isArray(q.priority) ? q.priority.join(',') : q.priority);
    if (q.missionId) params.set('missionId', q.missionId);
    if (q.ideaId) params.set('ideaId', q.ideaId);
    if (q.workId) params.set('workId', q.workId);
    if (q.parentTaskId) params.set('parentTaskId', q.parentTaskId);
    if (q.label) params.set('label', q.label);
    if (q.search) params.set('search', q.search);
    if (q.limit !== undefined) params.set('limit', String(q.limit));
    if (q.offset !== undefined) params.set('offset', String(q.offset));
    if (q.includeRun) params.set('includeRun', 'true');
    if (q.includeHidden) params.set('includeHidden', 'true');
    if (q.deliveryState) {
        const tokens = typeof q.deliveryState === 'string' ? [q.deliveryState] : q.deliveryState;
        if (tokens.length > 0) params.set('deliveryState', tokens.join(','));
    }
    if (q.includeDelivery) params.set('includeDelivery', 'true');
    if (q.includeDecisions) params.set('includeDecisions', 'true');
    if (q.view && q.view !== 'mine') params.set('view', q.view);
    if (q.orderBy === 'createdAt') params.set('orderBy', 'createdAt');
    if (q.involvedAgentId) params.set('involvedAgentId', q.involvedAgentId);
    const s = params.toString();
    return s ? `?${s}` : '';
}

/** Task board column table. `status` = one column per status; `focus` = grouped. */
export type TaskBoardLayout = 'status' | 'focus';

/**
 * Query for the Task board read (`GET /api/tasks/board`). Every field is
 * optional; the API clamps the bounds and defaults the rest.
 */
export interface TaskBoardQuery {
    /**
     * Record visibility (EW-P1-3) list tab, sent as `view`: `mine` (default — omitted),
     * `shared` or `organization`.
     */
    view?: RecordListView;
    layout?: TaskBoardLayout;
    /** Cards per column (API default 50, clamped 1..100). */
    columnLimit?: number;
    /**
     * Days of done / cancelled history (API default 7, clamped 1..90), or
     * `'all'` for every completed Task of any age.
     */
    terminalWindowDays?: TaskBoardTerminalWindow;
    /** Card order (API default `priority`); `updated` = most recently updated first. */
    sort?: TaskBoardSort;
    /** Restrict the board to these statuses; other columns read as empty. */
    status?: TaskStatus | TaskStatus[];
    priority?: TaskPriority | TaskPriority[];
    label?: string;
    search?: string;
    missionId?: string;
    ideaId?: string;
    workId?: string;
    teamId?: string;
    agentId?: string;
    goalId?: string;
    /** `true` = every sub-task; `'orphans'` = only those whose parent the filters leave out. */
    includeSubtasks?: boolean | 'orphans';
    includeTemplates?: boolean;
    /** Also read the recurring Tasks with their rhythm and next run. */
    includeRecurring?: boolean;
    includeHidden?: boolean;
    includeCancelled?: boolean;
    /** Only Tasks with an open decision of the caller. */
    waitingOnYou?: boolean;
}

/** One board column: its TRUE total under the filters, and a page of its cards. */
export interface TaskBoardColumn {
    key: string;
    statuses: TaskStatus[];
    total: number;
    cards: Task[];
    offset: number;
    limit: number;
    /** True when this column's read failed; the rest of the board still rendered. */
    failed: boolean;
}

/** A recurring Task as the strip above the board names it. */
export interface TaskBoardRecurringTask {
    id: string;
    slug: string;
    title: string;
    /** `ended` = it will not run again. */
    state: 'active' | 'paused' | 'ended';
    /** The RRULE or cron the rhythm is worded from; `cadenceHuman` is English only. */
    cadenceRaw: string | null;
    cadenceHuman: string;
    timezone: string;
    /** `null` unless it is active. */
    nextOccurrenceAt: string | null;
    /** The newest Task an ended one made. */
    lastOccurrenceAt: string | null;
}

export interface TaskBoardRecurring {
    total: number;
    /** By next run, the paused and the ended last; the API names at most 100. */
    tasks: TaskBoardRecurringTask[];
}

export interface TaskBoardResult {
    layout: TaskBoardLayout;
    columns: TaskBoardColumn[];
    columnLimit: number;
    /** The window the API applied: days, or `'all'` for no bound. */
    terminalWindowDays: TaskBoardTerminalWindow;
    /** The card order the API applied. */
    sort: TaskBoardSort;
    /**
     * Across every column, under the active filters. `null` = could not be counted; the whole
     * block is absent from an API that does not count yet.
     */
    counters?: { waitingOnYou: number | null };
    /** Only for `includeRecurring`. `null` = it could not be read. */
    recurring?: TaskBoardRecurring | null;
}

function buildBoardQuery(q: TaskBoardQuery = {}, extra: Record<string, string> = {}): string {
    const params = new URLSearchParams();
    if (q.layout) params.set('layout', q.layout);
    if (q.view && q.view !== 'mine') params.set('view', q.view);
    if (q.columnLimit !== undefined) params.set('columnLimit', String(q.columnLimit));
    if (q.terminalWindowDays !== undefined)
        params.set('terminalWindowDays', String(q.terminalWindowDays));
    if (q.sort) params.set('sort', q.sort);
    if (q.status) params.set('status', Array.isArray(q.status) ? q.status.join(',') : q.status);
    if (q.priority)
        params.set('priority', Array.isArray(q.priority) ? q.priority.join(',') : q.priority);
    for (const key of [
        'label',
        'search',
        'missionId',
        'ideaId',
        'workId',
        'teamId',
        'agentId',
        'goalId',
    ] as const) {
        const value = q[key];
        if (value) params.set(key, value);
    }
    if (q.includeSubtasks) params.set('includeSubtasks', String(q.includeSubtasks));
    for (const key of [
        'includeTemplates',
        'includeRecurring',
        'includeHidden',
        'includeCancelled',
        'waitingOnYou',
    ] as const) {
        if (q[key]) params.set(key, 'true');
    }
    for (const [key, value] of Object.entries(extra)) params.set(key, value);
    const s = params.toString();
    return s ? `?${s}` : '';
}

/** Which runs end with the Task: those that wait for their turn, or also those that work on it. */
export type TaskStopRuns = 'waiting' | 'all';

/** A run that works on a Task, with the name of its Agent (empty when that is unknown). */
export interface WorkingTaskRun {
    id: string;
    agentId: string;
    agentName: string;
}

export interface CancelledTask extends Task {
    stoppedRuns?: number;
    liveRuns?: WorkingTaskRun[];
}

function refusesStopRuns(err: unknown): boolean {
    if (!(err instanceof ApiResponseError)) return false;
    return err.statusCode === 400 && err.message.includes('stopRuns');
}

export const tasksAPI = {
    async list(query: ListTasksQuery = {}) {
        return serverFetch<{
            data: Task[];
            meta: { total: number; limit: number; offset: number };
        }>(`/tasks${buildQuery(query)}`, { method: 'GET' });
    },

    /** Task board read — every column with its true total and first page of cards. */
    async board(query: TaskBoardQuery = {}) {
        return serverFetch<TaskBoardResult>(`/tasks/board${buildBoardQuery(query)}`, {
            method: 'GET',
        });
    },

    /** One Task board column from an offset — "show more" for that column only. */
    async boardColumn(query: TaskBoardQuery, column: string, offset: number) {
        return serverFetch<TaskBoardColumn>(
            `/tasks/board/column${buildBoardQuery(query, { column, offset: String(Math.max(0, offset)) })}`,
            { method: 'GET' },
        );
    },

    async get(id: string) {
        try {
            return await serverFetch<Task>(`/tasks/${id}`, { method: 'GET' });
        } catch (err) {
            if (err instanceof ApiResponseError && err.statusCode === 404) {
                return null;
            }
            throw err;
        }
    },

    async create(input: {
        title: string;
        description?: string | null;
        status?: TaskStatus;
        priority?: TaskPriority;
        labels?: string[];
        missionId?: string | null;
        ideaId?: string | null;
        workId?: string | null;
        /**
         * The non-exclusive owners the API also accepts. A sub-task must
         * agree with its parent on the WHOLE owner tuple, so a caller
         * creating a child under an Agent/Team/Goal-owned parent has to be
         * able to send these three too.
         */
        teamId?: string | null;
        agentId?: string | null;
        goalId?: string | null;
        parentTaskId?: string | null;
        requireAllApprovers?: boolean;
        isolationMode?: TaskIsolationMode | null;
        /** EW-P2-3 — planning dates (ISO) + estimate in whole minutes. */
        dueAt?: string | null;
        startAt?: string | null;
        estimateMinutes?: number | null;
        acceptanceChecks?: TaskAcceptanceCheck[] | null;
        maxGateAttempts?: number | null;
        /**
         * Multi-repo: extra repositories by registry connection. Declared
         * here, not only on the server action, so a future refactor that
         * maps the DTO field by field cannot drop it without a type error.
         */
        extraRepos?: TaskExtraRepo[] | null;
    }) {
        return serverMutation<Task>({
            endpoint: '/tasks',
            data: input,
            method: 'POST',
            wrapInData: false,
        });
    },

    async update(
        id: string,
        patch: Partial<
            Pick<
                Task,
                | 'title'
                | 'description'
                | 'priority'
                | 'labels'
                | 'parentTaskId'
                | 'requireAllApprovers'
                | 'isolationMode'
                | 'acceptanceChecks'
                | 'maxGateAttempts'
                | 'workId'
                | 'missionId'
                | 'ideaId'
                | 'agentId'
                | 'extraRepos'
                | 'dueAt'
                | 'startAt'
                | 'estimateMinutes'
            >
        >,
    ) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}`,
            data: patch as Record<string, unknown>,
            method: 'PATCH',
            wrapInData: false,
        });
    },

    async remove(id: string) {
        return serverMutation<{ deleted: true }>({
            endpoint: `/tasks/${id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    /**
     * Wave 2 M7 — re-run the Task agent to resolve a workspace merge
     * conflict. 409 when `branchState !== 'conflict'`.
     */
    async resolveConflicts(id: string) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}/resolve-conflicts`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /**
     * Wave 2 M7 — delete the Task branch and reset its workspace
     * identity. Irreversible.
     */
    async discardBranch(id: string) {
        return serverMutation<{ ok: true }>({
            endpoint: `/tasks/${id}/discard-branch`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    // ── Board dispatch (kanban M3 / M4) ───────────────────────────

    /** Agents the board's picker offers for this Task. */
    async listRunCandidates(id: string) {
        return serverFetch<{ data: RunCandidateAgent[] }>(`/tasks/${id}/run-candidates`, {
            method: 'GET',
        });
    },

    /**
     * PR insights (kanban M5) — cached PR state + CI verdict for this
     * Task's pull request. The server owns the refresh throttle, so the
     * client may call this as often as it likes.
     */
    async prStatus(id: string, opts: { refresh?: boolean } = {}) {
        return serverFetch<TaskPrStatus>(
            `/tasks/${id}/pr-status${opts.refresh ? '?refresh=true' : ''}`,
            { method: 'GET' },
        );
    },

    /**
     * PR insights (kanban M6) — capped diff for this Task's PR (or its
     * pushed branch). `maxFiles`/`maxBytes` may only narrow the platform
     * caps; the API clamps anything larger.
     */
    async diff(id: string, opts: { maxFiles?: number; maxBytes?: number } = {}) {
        const params = new URLSearchParams();
        if (opts.maxFiles !== undefined) params.set('maxFiles', String(opts.maxFiles));
        if (opts.maxBytes !== undefined) params.set('maxBytes', String(opts.maxBytes));
        const query = params.toString();
        return serverFetch<TaskDiff>(`/tasks/${id}/diff${query ? `?${query}` : ''}`, {
            method: 'GET',
        });
    },
    /**
     * Re-litigation guard (memory upgrades M6) — settled decisions this
     * Task appears to re-open. Deterministic term-overlap check on the
     * API side; advisory only, never blocking. Returns
     * `{ conflicts, scanned, heuristic }`.
     */
    async decisionConflicts(id: string) {
        return serverFetch<DecisionConflictReportDto>(`/tasks/${id}/decision-conflicts`, {
            method: 'GET',
        });
    },

    /**
     * Run the Task now. `agentId` omitted lets the server resolve it;
     * an ambiguous / empty resolution answers 400 with a `code` +
     * `candidates` body the caller turns into the picker.
     */
    async run(id: string, agentId?: string | null) {
        return serverMutation<RunTaskResult>({
            endpoint: `/tasks/${id}/run`,
            data: agentId ? { agentId } : {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** 409 when the Agent is an assignee of the Task already. */
    async addAgentAssignee(id: string, agentId: string) {
        return serverMutation<{ id: string }>({
            endpoint: `/tasks/${id}/assignees`,
            data: { assigneeType: 'agent', assigneeId: agentId },
            method: 'POST',
            wrapInData: false,
        });
    },

    /** Run several Tasks at once — per-item results, never all-or-nothing. */
    async runBatch(items: { taskId: string; agentId?: string | null }[]) {
        return serverMutation<{ results: RunBatchItemResult[] }>({
            endpoint: `/tasks/run-batch`,
            data: {
                items: items.map((item) => ({
                    taskId: item.taskId,
                    ...(item.agentId ? { agentId: item.agentId } : {}),
                })),
            },
            method: 'POST',
            wrapInData: false,
        });
    },

    /** Keep feedback for the next run of the Task; `runNow` starts that run right away. */
    async reject(id: string, input: { feedback: string; runNow: boolean }) {
        return serverMutation<TaskRejection>({
            endpoint: `/tasks/${id}/reject`,
            data: input,
            method: 'POST',
            wrapInData: false,
        });
    },

    async transition(id: string, to: TaskStatus, force = false) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}/transition`,
            data: { to, force },
            method: 'POST',
            wrapInData: false,
        });
    },

    /**
     * Cancel a Task and end its runs. An API from before `stopRuns` refuses the
     * field; the Task is then cancelled as it always was, and the answer says
     * nothing about runs.
     */
    async cancelWithRuns(id: string, stopRuns: TaskStopRuns): Promise<CancelledTask> {
        try {
            return await serverMutation<CancelledTask>({
                endpoint: `/tasks/${id}/transition`,
                data: { to: 'cancelled', force: false, stopRuns },
                method: 'POST',
                wrapInData: false,
            });
        } catch (err) {
            if (!refusesStopRuns(err)) throw err;
            return tasksAPI.transition(id, 'cancelled');
        }
    },

    /** `meta` comes with `newest` only, and never from an API that does not know `newest`. */
    async listChat(id: string, opts: { limit?: number; offset?: number; newest?: boolean } = {}) {
        const params = new URLSearchParams();
        if (opts.newest) params.set('newest', 'true');
        if (opts.limit !== undefined) params.set('limit', String(opts.limit));
        if (opts.offset !== undefined) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return serverFetch<{ data: TaskChatMessage[]; meta?: { total: number } }>(
            `/tasks/${id}/chat${qs ? `?${qs}` : ''}`,
            { method: 'GET' },
        );
    },

    async postChat(id: string, body: string, attachments?: SentTaskChatFile[]) {
        return serverMutation<TaskChatMessage>({
            endpoint: `/tasks/${id}/chat`,
            data: { body, attachments },
            method: 'POST',
            wrapInData: false,
        });
    },

    async mentionCandidates(id: string, query: string) {
        return serverFetch<{ candidates: ConversationMentionCandidate[] }>(
            `/tasks/${id}/mention-candidates?q=${encodeURIComponent(query)}`,
        );
    },

    async editChat(messageId: string, body: string) {
        return serverMutation<TaskChatMessage>({
            endpoint: `/task-chat-messages/${messageId}`,
            data: { body },
            method: 'PATCH',
            wrapInData: false,
        });
    },

    /**
     * Phase 17.8 UI — promote a Task to a recurring template.
     *
     * `recurrenceRule` is an RRULE string per RFC 5545 (e.g.
     * `FREQ=WEEKLY;BYDAY=MO`). `TasksService.setRecurring`
     * validates the rule + computes the first `nextOccurrenceAt`
     * from now; rejects rules with no future occurrences.
     */
    async setRecurring(
        id: string,
        input: {
            recurrenceRule?: string;
            /** 5-field cron — XOR with recurrenceRule. */
            recurrenceCron?: string;
            recurrenceTimezone?: string;
            recurrenceEndsAt?: string;
            recurrenceMaxOccurrences?: number;
            /**
             * Overlap limit: a whole number 1..100 sets it, `null` clears it, omitted keeps it. Sent
             * without a cadence it updates only the limit of a Task that is already recurring.
             */
            recurrenceMaxOpenInstances?: number | null;
        },
    ) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}/recurring`,
            data: input as Record<string, unknown>,
            method: 'POST',
            wrapInData: false,
        });
    },

    /**
     * Phase 17.8 UI — demote a recurring template back to a plain
     * Task (clears `isRecurring` + all recurrence columns).
     */
    async clearRecurring(id: string) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}/recurring`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    // ── Schedule mode "Scheduled" (one-shot) ──────────────────────

    /** Schedule this Task to run once at `runAt` (ISO, future). */
    async schedule(id: string, runAt: string) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}/schedule`,
            data: { runAt },
            method: 'POST',
            wrapInData: false,
        });
    },

    /** Remove the one-shot schedule (back to Run Once). */
    async unschedule(id: string) {
        return serverMutation<Task>({
            endpoint: `/tasks/${id}/schedule`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    /**
     * Sub-tasks of a Task with their agent assignees + approval-gate
     * state — ONE call for the whole checklist (the API batches the two
     * side tables), so the section never fans out per row.
     */
    async listSubtasks(id: string) {
        return serverFetch<{ data: TaskSubtaskRow[]; meta: TaskSubtasksMeta }>(
            `/tasks/${id}/subtasks`,
            { method: 'GET' },
        );
    },

    // ── App Works delivery and cost (APW-08 T24 / T27) ─────────────

    /** `GET /api/tasks/:id/delivery` — where the merged change stands (`state: null` = untracked). */
    async delivery(id: string) {
        return serverFetch<TaskDeliveryView>(`/tasks/${id}/delivery`, { method: 'GET' });
    },

    /** **Close anyway** / **Close without deploying** — 422 `notClosable` unless merged, built or failed. */
    async closeDelivery(id: string, note?: string | null) {
        return serverMutation<TaskDeliveryView>({
            endpoint: `/tasks/${id}/delivery/close`,
            data: note ? { note } : {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** **Try once more** — consumes the Task's open `delivery-failed` escalation (202). */
    async deliveryFollowUp(id: string, escalationId: string) {
        return serverMutation<TaskDeliveryFollowUpResponse>({
            endpoint: `/tasks/${id}/delivery/follow-up`,
            data: { escalationId },
            method: 'POST',
            wrapInData: false,
        });
    },

    /**
     * APW-08 T27 — **Create a fix Task**: the follow-up Task for the change's current failure
     * (201; `created: false` = the one already filed). 422 `fixTaskUnavailable` otherwise.
     */
    async deliveryFixTask(id: string) {
        return serverMutation<TaskDeliveryFixTaskResponse>({
            endpoint: `/tasks/${id}/delivery/fix-task`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** `GET /api/tasks/:id/cost` — the Task's runs and what they cost (`null` = unknown). */
    async cost(id: string) {
        return serverFetch<TaskCostView>(`/tasks/${id}/cost`, { method: 'GET' });
    },

    /** Judgment layer G3 — the escalations recorded for this Task (newest first). */
    async listEscalations(id: string) {
        return serverFetch<{ data: AgentEscalationDto[] }>(`/tasks/${id}/escalations`, {
            method: 'GET',
        });
    },

    /** Per-Task activity feed (rows stamped resourceType='task'). */
    async listActivity(id: string, opts: { limit?: number; offset?: number } = {}) {
        const params = new URLSearchParams();
        if (opts.limit !== undefined) params.set('limit', String(opts.limit));
        if (opts.offset !== undefined) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return serverFetch<{ data: TaskActivityRow[]; meta: { total: number } }>(
            `/tasks/${id}/activity${qs ? `?${qs}` : ''}`,
            { method: 'GET' },
        );
    },

    // FU-5 — attachments.
    async listAttachments(id: string): Promise<TaskAttachmentRow[]> {
        return serverFetch<TaskAttachmentRow[]>(`/tasks/${id}/attachments`, { method: 'GET' });
    },

    async addAttachment(
        id: string,
        uploadId: string,
        role: TaskAttachmentRole = 'initial',
        filename?: string,
    ): Promise<TaskAttachmentRow> {
        return serverMutation<TaskAttachmentRow>({
            endpoint: `/tasks/${id}/attachments`,
            data: { uploadId, role, filename },
            method: 'POST',
            wrapInData: false,
        });
    },

    async removeAttachment(id: string, attachmentId: string): Promise<{ deleted: true }> {
        return serverMutation<{ deleted: true }>({
            endpoint: `/tasks/${id}/attachments/${attachmentId}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};

/**
 * FU-5 — Task attachment row as surfaced by
 * `GET /api/tasks/:id/attachments`. Mirrors the `TaskAttachment`
 * entity columns + the joined upload metadata the service returns so
 * the UI doesn't need a second hop.
 */
/** Attachment role — input material vs worked output. */
export type TaskAttachmentRole = 'initial' | 'result';

/**
 * One row of the Task-detail Subtasks checklist
 * (`GET /api/tasks/:id/subtasks`) — the Task row plus the side-table
 * facts the checklist renders (agent chips + approval badge).
 */
export interface TaskSubtaskRow extends Task {
    agentAssigneeIds: string[];
    /** Their names by id, sent to a reader who does not own the parent Task. */
    agentAssigneeNames?: Record<string, string>;
    userAssigneeIds: string[];
    approverCount: number;
    approvedCount: number;
    requiresApproval: boolean;
    approvalCleared: boolean;
}

export interface TaskSubtasksMeta {
    total: number;
    /** Checklist numerator — children already in `done`. */
    doneCount: number;
}

/** One row of the per-Task activity feed (`GET /api/tasks/:id/activity`). */
export interface TaskActivityRow {
    id: string;
    actionType: string;
    action: string;
    status: string;
    summary: string;
    details?: Record<string, unknown> | null;
    createdAt: string;
    /** Who did it. Absent from an API that does not name them yet. */
    actor?: TaskActivityActor | null;
}

/** Who did what a row of a Task's activity says. */
export interface TaskActivityActor {
    kind: 'agent' | 'user' | 'external' | 'system';
    /** `null` when there is no name to show. */
    name: string | null;
}

export interface TaskAttachmentRow {
    id: string;
    taskId: string;
    uploadId: string;
    /** The name it was attached under; `upload.filename` is the one of the stored file. */
    filename?: string | null;
    /** `initial` (input, default) | `result` (agent/human output). */
    role?: TaskAttachmentRole;
    createdAt: string;
    /** Sent to a reader who does not own the Task: whether its Work lets them open the file. */
    canOpen?: boolean;
    upload?: {
        id: string;
        filename: string;
        contentType: string;
        sizeBytes: number;
        downloadUrl?: string;
    } | null;
}

export interface TaskChatMention {
    type: 'user' | 'agent' | 'kb';
    id?: string;
    slug?: string;
}

/**
 * APW-08 T54 — who wrote a chat message: {@link TaskAuthorType} plus `'system'`, a platform post
 * (a delivery-chain progress line) on a Task with no Agent, which carries no author id.
 */
export type TaskChatAuthorType = TaskAuthorType | 'system';

/** A file to send with a message: an upload of the Work the Task belongs to. */
export interface SentTaskChatFile {
    uploadId: string;
    /** The name the file has on the sender's device. */
    filename?: string;
}

/** A file of a message. Only the id is there when nobody can open the file any more. */
export interface TaskChatFile {
    uploadId: string;
    filename?: string | null;
    mimeType?: string | null;
    sizeBytes?: number | null;
    url?: string;
}

export interface TaskChatMessage {
    id: string;
    taskId: string;
    authorType: TaskChatAuthorType;
    /** `null` only on a `'system'` post. */
    authorId: string | null;
    /** EW-P1-2 — display attribution for an `'integration'` author. */
    externalAuthor?: { name: string; avatarUrl?: string | null; source: string } | null;
    /**
     * The name the app shows for a person or an Agent author: a person's display name, else
     * their username, never an e-mail address. Absent when there is none to show.
     */
    authorName?: string;
    /** The author is a person or an Agent the account no longer has. */
    authorDeleted?: true;
    /** For a keyed post, the pre-rendered English — shown when the key cannot be rendered. */
    body: string;
    /**
     * APW-08 T54 (FR-43) — a platform post's copy key, relative to `dashboard.tasksPage`
     * (`deliveryPosts.live`), rendered in the reader's locale. Absent / null on every message a
     * person, an agent or an integration wrote.
     */
    messageKey?: string | null;
    /** APW-08 T54 — the values `messageKey`'s copy takes. */
    messageParams?: Record<string, string | number> | null;
    mentions: TaskChatMention[] | null;
    attachments: TaskChatFile[] | null;
    editedAt: string | null;
    createdAt: string;
    updatedAt: string;
}
