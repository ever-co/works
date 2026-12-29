import 'server-only';
import type { FleetScheduleView } from '@ever-works/contracts';
import type { ScheduledRunSkipReason } from './items-generator';
import { serverFetch } from './server-api';

/** Which scheduling mechanism a row projects from (mirrors the API contract). */
export type ScheduleSourceType =
    | 'recurring_task'
    | 'agent_heartbeat'
    | 'work_schedule'
    | 'mission_tick'
    | 'source_validation'
    | 'data_sync'
    | 'inbound_trigger'
    /** Schedules on computers (FL-13): a Command scheduled on one of the person's computers. */
    | 'node_schedule'
    /** APW-02 T53: an App Work's upstream sync (read only; Sync now is on the Upstream tab). */
    | 'app_upstream_sync';

export type ScheduleOwnerType =
    | 'task'
    | 'agent'
    | 'work'
    | 'mission'
    | 'trigger'
    | 'node'
    /** APW-02 T53. */
    | 'app_work';

export type ScheduleStatus = 'active' | 'paused' | 'disabled' | 'error' | 'ended';

/** The failures in a row of a recurring Task, as the row shows them. */
export interface ScheduleFailures {
    streak: number;
    lastError: string | null;
    /** Set when the platform paused it for failing. */
    autoPausedAt: string | null;
    pausesAfter: number;
}

/**
 * Why a schedule stopped without a person. `unknown`: it was paused before the platform kept the
 * reason, and its last run failed.
 */
export type ScheduleStopReason = 'failures' | 'plan' | 'source' | 'unknown';

export interface ScheduleStop {
    reason: ScheduleStopReason;
    /** ISO instant it stopped, null when it was not recorded. */
    at: string | null;
    /** Failures in a row, when they are the reason. */
    failures: number | null;
}

/**
 * One unified schedule row returned by `GET /api/schedules`. Mirrors the
 * agent-side `ScheduleView` (kept as a local interface, matching the
 * `ActivityLogEntry` convention in `lib/api/activity-log.ts`).
 */
export interface ScheduleEntry {
    id: string;
    sourceType: ScheduleSourceType;
    ownerType: ScheduleOwnerType;
    ownerId: string;
    ownerName: string;
    ownerLink: string;
    cadenceRaw: string | null;
    cadenceHuman: string;
    nextRunAt: string | null;
    lastRunAt: string | null;
    lastRunStatus: string | null;
    status: ScheduleStatus;
    enabled: boolean;
    // Schedules workspace — additive fields (the API adds them; older
    // responses simply omit them, so every one is optional here).
    agentId?: string | null;
    agentName?: string | null;
    health?: ScheduleHealth;
    controls?: ScheduleControls;
    pausedAt?: string | null;
    nextRunReasonKey?: ScheduleNextRunReasonKey | null;
    failures?: ScheduleFailures | null;
    /** Null when it runs or somebody paused it; absent when the read did not say. */
    stopped?: ScheduleStop | null;
    // Schedules on computers (FL-13) — workspace reads only.
    nodeId?: string | null;
    nodeName?: string | null;
    nodeTimeZone?: string | null;
    nodeSchedule?: FleetScheduleView;
    /** FL-13 P2: a recurring Task the Schedules dialog made — each fire is an Agent session on `nodeId`. */
    agentSession?: boolean;
}

export type ScheduleNextRunReasonKey =
    'paused' | 'eventDriven' | 'ended' | 'beyondLookahead' | 'notScheduledYet' | 'ownerInactive';

export type ScheduleHealthReason =
    | 'impossible-date'
    | 'ended'
    | 'exhausted'
    | 'past-one-shot'
    | 'unparseable'
    | 'no-agent'
    | 'owner-archived'
    | 'consent-missing'
    | 'node-removed'
    | 'node-unsupported';

export type ScheduleRepairClass = 'automatic' | 'choice' | 'none';

/** Translation key (under `dashboard.schedules.health.reasons`) per reason. */
export type ScheduleHealthReasonKey =
    | 'impossibleDate'
    | 'ended'
    | 'exhausted'
    | 'pastOneShot'
    | 'unparseable'
    | 'noAgent'
    | 'ownerArchived'
    | 'consentMissing'
    | 'nodeRemoved'
    | 'nodeUnsupported';

export interface ScheduleHealth {
    ok: boolean;
    reason: ScheduleHealthReason | null;
    reasonKey: ScheduleHealthReasonKey | null;
    repair: ScheduleRepairClass;
    checkedAt: string | null;
}

export type ScheduleControlName = 'runNow' | 'pause' | 'resume' | 'edit' | 'duplicate' | 'reassign';

export type ScheduleControlReasonKey =
    | 'eventDriven'
    | 'managedOnWork'
    | 'alreadyPaused'
    | 'notPaused'
    | 'ended'
    | 'ownerArchived'
    | 'ownerInactive'
    | 'noAgent'
    | 'noAuthoredForm'
    | 'notAvailableYet'
    | 'nodeOffline'
    | 'consentMissing'
    | 'runsOnComputer'
    | 'resumeFirst'
    | 'workPaused'
    | 'workReadOnly'
    | 'updatesSwitchedOff';

export interface ScheduleControls {
    runNow: boolean;
    pause: boolean;
    resume: boolean;
    edit: boolean;
    duplicate: boolean;
    reassign: boolean;
    pauseNeedsAcknowledgement: boolean;
    disabledReasons: Partial<Record<ScheduleControlName, ScheduleControlReasonKey>>;
}

/** `POST /api/schedules/:id/duplicate`: the copy, paused. */
export interface ScheduleCopy {
    id: string;
    name: string;
    ownerLink: string;
}

/** `GET /api/schedules/page` — one page of the workspace list. */
export interface SchedulePage {
    items: ScheduleEntry[];
    nextCursor: string | null;
    total: number;
    unfilteredTotal: number;
    countsBySourceType: Record<ScheduleSourceType, number>;
    /**
     * Per-source counts taken BEFORE the filters. Optional because an API
     * replica that predates the field simply omits it — callers fall back to
     * `countsBySourceType` rather than crashing on `undefined`.
     */
    unfilteredCountsBySourceType?: Record<ScheduleSourceType, number>;
    countsByStatus: Record<ScheduleStatus, number>;
    healthCounts: { ok: number; neverRuns: number };
    degradedSources: ScheduleSourceType[];
    healthCheckedAt: string | null;
    generatedAt: string;
}

export interface GetSchedulePageParams extends GetSchedulesParams {
    cursor?: string | null;
    limit?: number;
    agentId?: string;
    status?: ScheduleStatus;
    health?: 'ok' | 'never-runs';
    /** Only the ones that stopped without a person. */
    stoppedOnly?: boolean;
    q?: string;
}

export type ScheduleOccurrenceOutcome =
    'upcoming' | 'paused' | 'running' | 'ran' | 'failed' | 'did-not-run' | 'unknown';

/** Translation key (under `dashboard.schedules.calendar.reasons`) per reason. */
export type ScheduleOccurrenceReasonKey =
    | 'pausedAtTheTime'
    | 'noAgent'
    | 'tooManyOpen'
    | 'cancelled'
    | 'computerOffline'
    | 'stillRunning'
    | 'syncSkipped';

/** One time of one schedule. */
export interface ScheduleOccurrence {
    scheduleId: string;
    expectedAt: string;
    outcome: ScheduleOccurrenceOutcome;
    evidence: 'run' | 'sourceRecord' | 'none';
    runId: string | null;
    /** Where the outcome is told when there is no run to open. */
    link: string | null;
    durationMs: number | null;
    costCents: number | null;
    reasonKey: ScheduleOccurrenceReasonKey | null;
}

export interface ScheduleCalendarEntry {
    id: string;
    sourceType: ScheduleSourceType;
    name: string;
    link: string;
    cadenceRaw: string | null;
    cadenceHuman: string;
    status: ScheduleStatus;
    agentId: string | null;
    agentName: string | null;
}

/** `GET /api/schedules/calendar`: every time inside a window. */
export interface ScheduleCalendar {
    from: string;
    to: string;
    generatedAt: string;
    schedules: ScheduleCalendarEntry[];
    occurrences: ScheduleOccurrence[];
    /** Schedules with more times than fit: only their first `shown` are here, or none. */
    truncated: { scheduleId: string; shown: number }[];
    neverRuns: number;
    eventDriven: number;
    /** The next planned time of the matching schedules, also outside the window. */
    nextRunAt: string | null;
    degradedSources: ScheduleSourceType[];
}

export interface GetScheduleCalendarParams extends Omit<GetSchedulePageParams, 'cursor' | 'limit'> {
    from: string;
    to: string;
}

export interface ScheduleHealthFlag {
    id: string;
    sourceType: ScheduleSourceType;
    ownerName: string;
    ownerLink: string;
    reason: ScheduleHealthReason;
    reasonKey: ScheduleHealthReasonKey;
    repair: ScheduleRepairClass;
    before: string | null;
    after: string | null;
    afterKey?: 'clearEndDate' | 'clearOccurrenceCap' | null;
    beforeHash: string | null;
}

/** `GET /api/schedules/health` — the side-effect-free NEVER RUNS summary. */
export interface ScheduleHealthSummary {
    checkedAt: string;
    counts: {
        ok: number;
        neverRuns: number;
        byReason: Partial<Record<ScheduleHealthReason, number>>;
    };
    flagged: ScheduleHealthFlag[];
    degradedSources: ScheduleSourceType[];
}

/** `POST /api/schedules/:id/run-now`. Only `run` carries run ids: the other kinds make no Run. */
export type ScheduleRunNowResult =
    | {
          kind: 'run';
          scheduleId: string;
          runIds: string[];
          parked: boolean;
          queuedReason: string | null;
          taskId: string | null;
          nextRunAt: string | null;
      }
    | {
          kind: 'mission-tick';
          scheduleId: string;
          missionId: string;
          ownerLink: string;
          outcome: string;
          ideasCreated: number | null;
          ideasQueued: number | null;
      }
    | {
          kind: 'work-update';
          scheduleId: string;
          workId: string;
          ownerLink: string;
          nextRunAt: string | null;
          /** Why nothing started. Absent when the update started. */
          skipped?: ScheduledRunSkipReason;
      }
    | {
          kind: 'data-sync';
          scheduleId: string;
          workId: string;
          ownerLink: string;
          outcome: 'synced' | 'started' | 'skipped' | 'failed';
          reason: string | null;
      };

export interface GetSchedulesParams {
    sourceType?: ScheduleSourceType;
    entityKind?: ScheduleOwnerType;
    enabledOnly?: boolean;
}

/** The filters the list and the calendar share. */
function filterQuery(params: GetSchedulePageParams): URLSearchParams {
    const query = new URLSearchParams();
    if (params.sourceType) query.set('sourceType', params.sourceType);
    if (params.entityKind) query.set('entityKind', params.entityKind);
    if (params.enabledOnly) query.set('enabledOnly', 'true');
    if (params.agentId) query.set('agentId', params.agentId);
    if (params.status) query.set('status', params.status);
    if (params.health) query.set('health', params.health);
    if (params.stoppedOnly) query.set('stoppedOnly', 'true');
    if (params.q) query.set('q', params.q);
    return query;
}

/** Everything of the workspace, or the schedules of one Agent. */
export type ScheduleBreakerScope = { scope: 'workspace' } | { scope: 'agent'; agentId: string };

/** What a pause of many schedules would do, asked before the person confirms. */
export interface SchedulePausePreview {
    agentName: string | null;
    count: number;
    includesHeartbeat: boolean;
    /** Missions among them: each is paused as a whole. */
    missionCount: number;
    /** On, and staying on: steered elsewhere, or not this person's to pause. */
    leftOutCount: number;
    /** Going on or waiting. A pause never stops them. */
    inFlightRunCount: number;
    limit: number;
    tooMany: boolean;
    degraded: ScheduleSourceType[];
}

/** A pause of many schedules that can still be undone. */
export interface ScheduleBulkPause {
    bulkActionId: string;
    scope: ScheduleBreakerScope['scope'];
    agentId: string | null;
    agentName: string | null;
    pausedCount: number;
    pausedAt: string;
    undoUntil: string;
    undoSecondsLeft: number;
}

export interface ScheduleBulkPauseResult extends ScheduleBulkPause {
    includedHeartbeat: boolean;
    inFlightRunCount: number;
    skipped: number;
    degraded: ScheduleSourceType[];
}

export interface ScheduleBulkUndoResult {
    bulkActionId: string;
    restored: number;
    skipped: number;
    skippedReasons: Partial<Record<'changed' | 'removed' | 'failed', number>>;
}

export const schedulesAPI = {
    getAll: async (params?: GetSchedulesParams): Promise<ScheduleEntry[]> => {
        const searchParams = new URLSearchParams();
        if (params?.sourceType) searchParams.set('sourceType', params.sourceType);
        if (params?.entityKind) searchParams.set('entityKind', params.entityKind);
        if (params?.enabledOnly) searchParams.set('enabledOnly', 'true');
        const query = searchParams.toString();
        return serverFetch<ScheduleEntry[]>(`/schedules${query ? `?${query}` : ''}`);
    },

    getPage: async (params: GetSchedulePageParams = {}): Promise<SchedulePage> => {
        const searchParams = filterQuery(params);
        if (params.cursor) searchParams.set('cursor', params.cursor);
        if (params.limit) searchParams.set('limit', String(params.limit));
        const query = searchParams.toString();
        return serverFetch<SchedulePage>(`/schedules/page${query ? `?${query}` : ''}`);
    },

    getCalendar: async (params: GetScheduleCalendarParams): Promise<ScheduleCalendar> => {
        const searchParams = filterQuery(params);
        searchParams.set('from', params.from);
        searchParams.set('to', params.to);
        return serverFetch<ScheduleCalendar>(`/schedules/calendar?${searchParams.toString()}`);
    },

    getHealth: async (): Promise<ScheduleHealthSummary> =>
        serverFetch<ScheduleHealthSummary>('/schedules/health'),

    runNow: async (
        id: string,
        options: { confirm?: boolean; force?: boolean } = {},
    ): Promise<ScheduleRunNowResult> =>
        serverFetch<ScheduleRunNowResult>(`/schedules/${encodeURIComponent(id)}/run-now`, {
            method: 'POST',
            // FL-13: a Command schedule on a computer runs only with `confirm` (FR-25). A
            // recurring Task at its open-instance limit runs only with `force` (owner's choice).
            ...(options.confirm || options.force
                ? {
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                          ...(options.confirm ? { confirm: true } : {}),
                          ...(options.force ? { force: true } : {}),
                      }),
                  }
                : {}),
        }),

    pause: async (id: string, acknowledgeMissionPause = false): Promise<ScheduleEntry> =>
        serverFetch<ScheduleEntry>(`/schedules/${encodeURIComponent(id)}/pause`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(acknowledgeMissionPause ? { acknowledgeMissionPause: true } : {}),
        }),

    resume: async (id: string): Promise<ScheduleEntry> =>
        serverFetch<ScheduleEntry>(`/schedules/${encodeURIComponent(id)}/resume`, {
            method: 'POST',
        }),

    duplicate: async (id: string): Promise<ScheduleCopy> =>
        serverFetch<ScheduleCopy>(`/schedules/${encodeURIComponent(id)}/duplicate`, {
            method: 'POST',
        }),

    reassign: async (id: string, agentId: string): Promise<ScheduleEntry> =>
        serverFetch<ScheduleEntry>(`/schedules/${encodeURIComponent(id)}/reassign`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agentId }),
        }),

    previewPauseAll: async (scope: ScheduleBreakerScope): Promise<SchedulePausePreview> => {
        const query = new URLSearchParams(scope);
        return serverFetch<SchedulePausePreview>(`/schedules/disable-all/preview?${query}`);
    },

    pauseAll: async (
        body: ScheduleBreakerScope & { confirm?: string },
    ): Promise<ScheduleBulkPauseResult> =>
        serverFetch<ScheduleBulkPauseResult>('/schedules/disable-all', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        }),

    getLatestBulkPause: async (): Promise<{ batch: ScheduleBulkPause | null }> =>
        serverFetch<{ batch: ScheduleBulkPause | null }>('/schedules/bulk/latest'),

    undoBulkPause: async (bulkActionId: string): Promise<ScheduleBulkUndoResult> =>
        serverFetch<ScheduleBulkUndoResult>(
            `/schedules/bulk/${encodeURIComponent(bulkActionId)}/undo`,
            { method: 'POST' },
        ),
};
