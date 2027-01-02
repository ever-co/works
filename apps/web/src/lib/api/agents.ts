import 'server-only';
import {
    AGENT_STATUS_BATCH_MAX,
    type AgentCapabilitiesPayload,
    type AgentHeldWorkDto,
    type AgentIdentityDto,
    type AgentPromptPreview,
    type AgentRunTimeLimitDefaults,
    type AgentStatusDto,
    type MergePolicyOverride,
    type RecordListView,
} from '@ever-works/contracts';
import { ApiResponseError, serverFetch, serverMutation } from './server-api';
import { nullIfNotThere } from './not-found-or-throw';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 5 web client mirroring the
 * agent-side `AgentDto` (`packages/agent/src/agents/types.ts`).
 * Kept in lockstep manually: the API contract is what the page
 * consumes and we don't want a runtime dep on the agent package
 * from apps/web for a DTO.
 *
 * Wire dates are ISO strings (NestJS class-transformer default).
 * The web keeps them as strings until a renderer formats them.
 */

export type AgentScope = 'tenant' | 'mission' | 'work' | 'idea';
export type AgentAvatarMode = 'initials' | 'icon' | 'image';

export type AgentFileName = 'SOUL.md' | 'AGENTS.md' | 'HEARTBEAT.md' | 'TOOLS.md' | 'agent.yml';

// ── Agent Dispatch Guardrails ──
// Pure guardrail types + the action-type tuple live in a
// `server-only`-free module (`agents.shared.ts`) so `'use client'`
// components (e.g. AgentGuardrailsCard) can import them without pulling
// this server-only module into the client bundle. Re-exported here so
// server-side callers keep one import site.
export {
    AGENT_IDLE_BEHAVIORS,
    isAgentIdleBehavior,
    type AgentIdleBehavior,
    AGENT_GUARDRAIL_ACTION_TYPES,
    type AgentGuardrailActionType,
    type AgentGuardrailsMode,
    type AgentGuardrails,
    type AgentAssignCandidate,
    type AgentPickerOption,
    type AgentStatus,
    type AgentRunSession,
    type AgentRunSessionStatus,
    type AgentRunTriggerKind,
    type ListRunSessionsQuery,
    type RunSteerResponse,
    type RunInterruptResponse,
    type RunResumeResponse,
    type AgentCollaboratorCandidate,
    type AgentRunSessionDetail,
    type AgentRunTimelineEntry,
    type AgentRunTimelineEntryKind,
    type SessionDetailQuery,
} from './agents.shared';
import type {
    AgentIdleBehavior,
    AgentGuardrails,
    AgentStatus,
    AgentRunSession,
    AgentRunSessionDetail,
    AgentRunSessionStatus,
    ListRunSessionsQuery,
    RunSteerResponse,
    RunInterruptResponse,
    RunResumeResponse,
    AgentCollaboratorCandidate,
    SessionDetailQuery,
} from './agents.shared';

export interface AgentPermissions {
    canCreateAgents: boolean;
    canAssignTasks: boolean;
    canEditSkills: boolean;
    canEditAgentFiles: boolean;
    canSpend: boolean;
    canCommitToRepo: boolean;
    canOpenPullRequests: boolean;
    canCallExternalTools: boolean;
}

export interface AgentTarget {
    type: 'mission' | 'work' | 'idea';
    id: string;
}

// Agent Scorecards — mirrors `AgentScorecardMetric` / `AgentScorecardPeriod`
// / `AgentScorecardSource` on the agent entity. Quantified per-Agent goals.
export type AgentScorecardPeriod = 'weekly' | 'monthly' | 'quarterly';

export type AgentScorecardSource = 'runs-completed' | 'tasks-done' | 'prs-merged';

export interface AgentScorecardMetric {
    key: string;
    label: string;
    target: number;
    /** Null only for a counted metric: its count could not be read. */
    current: number | null;
    floor?: number | null;
    stretch?: number | null;
    unit?: string | null;
    period: AgentScorecardPeriod;
    /** What the platform counts for this metric; absent = a person types `current`. */
    countedFrom?: AgentScorecardSource | null;
}

export interface Agent {
    id: string;
    userId: string;
    /** `false` = a colleague's Agent: only its overview can be read. Older APIs do not say. */
    viewerCanManage?: boolean;
    scope: AgentScope;
    missionId: string | null;
    ideaId: string | null;
    workId: string | null;
    name: string;
    slug: string;
    title: string | null;
    capabilities: string | null;
    aiProviderId: string | null;
    modelId: string | null;
    /**
     * Environments (Settings → Environments) — assigned runtime
     * Environment id; null = platform default runtime.
     */
    environmentId: string | null;
    maxSkillContextTokens: number;
    status: AgentStatus;
    permissions: AgentPermissions;
    targets: AgentTarget[] | null;
    /**
     * Teams & Companies spec §1.2 — direct-manager edge for the org
     * chart (additive, descriptive-only in v1; same-org enforced by
     * the API service).
     */
    reportsToAgentId: string | null;
    guardrails: AgentGuardrails | null;
    heartbeatCadence: string | null;
    idleBehavior: AgentIdleBehavior;
    nextHeartbeatAt: string | null;
    /**
     * The HEARTBEAT's last run (claim time) and how it ended — heartbeat-only;
     * Task runs never write it. For the last run of any kind see `latestRun`.
     */
    lastRunAt: string | null;
    lastRunStatus: string | null;
    /**
     * The most recent ENDED run of any kind (Task, fleet, heartbeat, chat):
     * when it finished and how. Present on the Agents LIST and on the read of
     * one Agent; `null` = it never ran to an end; absent = not computed.
     */
    latestRun?: { status: string; finishedAt: string } | null;
    /**
     * The caller's ACTIVE recurring Tasks that drive this Agent — present on
     * the Agents LIST only. `activeCount: 0` ("none") is only sent for the
     * caller's own Agents; absent = not computed, and the card says nothing.
     */
    recurringTasks?: { activeCount: number; nextRunAt: string | null };
    errorCount: number;
    pauseAfterFailures: number;
    /** How long a run may take, in seconds; null = the default applies. */
    maxRunDurationSeconds?: number | null;
    /** What applies without an own limit; absent on an API that has no such limit yet. */
    runTimeLimitDefaults?: AgentRunTimeLimitDefaults;
    avatarMode: AgentAvatarMode;
    avatarIcon: string | null;
    avatarImageUploadId: string | null;
    scorecard: AgentScorecardMetric[] | null;
    /**
     * Merge-policy matrix (Wave 3, D4) — the Agent-scoped PARTIAL override,
     * the MOST specific scope. Omitted fields inherit Work → organization →
     * tenant → platform default; `null` clears the Agent override.
     */
    mergePolicy?: MergePolicyOverride | null;
    /**
     * Capabilities tab — per-Agent init script (advisory v1: stored +
     * surfaced; consumed at session/workspace bootstrap where the
     * runtime supports it).
     */
    initScript: string | null;
    contentHash: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface ListAgentsQuery {
    /**
     * Record visibility (EW-P1-3) list tab, sent as `view`: `mine` (default — omitted),
     * `shared` or `organization`.
     */
    view?: RecordListView;
    scope?: AgentScope;
    status?: AgentStatus;
    /** Agents in ANY of these statuses. The API reads `status` first when both are sent. */
    statuses?: AgentStatus[];
    missionId?: string;
    ideaId?: string;
    workId?: string;
    /**
     * Agents ASSIGNED to this Work (their `targets` include
     * it) — as opposed to `workId`, which matches Agents pinned to the
     * Work by scope. The Work header's Agents dropdown unions the two.
     */
    assignedWorkId?: string;
    /**
     * The Idea counterpart of `assignedWorkId` — Agents ASSIGNED to this
     * Idea through their `targets`, as opposed to `ideaId`, which matches
     * Agents pinned to the Idea by scope. The Idea detail rail unions the
     * two.
     */
    assignedIdeaId?: string;
    search?: string;
    limit?: number;
    offset?: number;
}

export interface ListAgentsResponse {
    data: Agent[];
    meta: { total: number; limit: number; offset: number };
}

export interface CreateAgentInput {
    scope: AgentScope;
    missionId?: string | null;
    ideaId?: string | null;
    workId?: string | null;
    name: string;
    title?: string | null;
    capabilities?: string | null;
    aiProviderId?: string | null;
    modelId?: string | null;
    maxSkillContextTokens?: number;
    heartbeatCadence?: string | null;
    idleBehavior?: AgentIdleBehavior;
    pauseAfterFailures?: number;
    permissions?: Partial<AgentPermissions>;
    targets?: AgentTarget[] | null;
    avatarMode?: AgentAvatarMode;
    avatarIcon?: string | null;
    avatarImageUploadId?: string | null;
}

export interface UpdateAgentInput {
    name?: string;
    title?: string | null;
    capabilities?: string | null;
    aiProviderId?: string | null;
    modelId?: string | null;
    /** Environments — published Environment id; null clears to default. */
    environmentId?: string | null;
    maxSkillContextTokens?: number;
    heartbeatCadence?: string | null;
    idleBehavior?: AgentIdleBehavior;
    pauseAfterFailures?: number;
    permissions?: Partial<AgentPermissions>;
    targets?: AgentTarget[] | null;
    avatarMode?: AgentAvatarMode;
    avatarIcon?: string | null;
    avatarImageUploadId?: string | null;
    /** Teams & Companies spec §3 — additive PATCH field (null clears the manager edge). */
    reportsToAgentId?: string | null;
    scorecard?: AgentScorecardMetric[] | null;
    /** Merge-policy matrix (Wave 3, D4) — PARTIAL; `null` clears the override. */
    mergePolicy?: MergePolicyOverride | null;
    /** Capabilities tab — init script; `null` (or blank) clears it. */
    initScript?: string | null;
    /** 60 to 14400 seconds; `null` goes back to the default. */
    maxRunDurationSeconds?: number | null;
}

export interface AgentFileBody {
    name: AgentFileName;
    body: string;
    hash: string;
    storage: 'git' | 'db';
}

/** One text an Agent file had, as the list of its versions shows it. */
export interface AgentFileVersion {
    id: string;
    savedAt: string;
    /** `system`: the text was there before versions were kept, or it came with an import. */
    authorKind: 'user' | 'agent' | 'system';
    byYou: boolean;
    characters: number;
    current: boolean;
}

export interface AgentFileVersionPage {
    data: AgentFileVersion[];
    meta: { total: number; limit: number; offset: number };
}

export type AgentContextLoadState = 'under' | 'near' | 'over';

export type AgentContextSectionName =
    | 'identity'
    | 'role'
    | 'capabilities'
    | 'operating-loop'
    | 'tools'
    | 'skills'
    | 'scope-advanced-prompts'
    | 'scope-context'
    | 'recent-activity'
    | 'recent-runs'
    | 'output-contract';

export interface AgentContextUse {
    usedTokens: number;
    /** `null` when only the limit of everything together applies. */
    budgetTokens: number | null;
    /** What no run reads. */
    skippedTokens: number;
    state: AgentContextLoadState;
}

export interface AgentContextSection extends AgentContextUse {
    name: AgentContextSectionName;
}

export interface AgentContextFile {
    name: AgentFileName;
    /** `null` for a file whose text no run reads. */
    section: AgentContextSectionName | null;
    tokens: number;
    characters: number;
    /** How many characters at the start of the file no run reads. */
    skippedCharacters: number;
    skippedTokens: number;
}

/** How much of each section an Agent reads in a scheduled run, measured from the saved texts. */
export interface AgentContextLoad {
    total: AgentContextUse & { budgetTokens: number };
    sections: AgentContextSection[];
    files: AgentContextFile[];
    skills: { bound: number; skipped: string[] };
}

export interface AgentFileVersionText {
    id: string;
    savedAt: string;
    body: string;
}

export interface RestoredAgentFile {
    newHash: string;
    /** The hash of the Agent's files right before the version came back. */
    replacedHash: string;
    body: string;
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 6a. Per-Agent export
 * envelope (mirrors `AgentExportEnvelope` on the API side). Carried
 * as JSON in the response body of `GET /agents/:id/export` and as
 * the request body of `POST /agents/import`.
 */
export interface AgentExportEnvelope {
    version: 1;
    meta: {
        exportedAt: string;
        sourceAgentId?: string;
        sourceUserId?: string;
        appVersion?: string;
    };
    identity: {
        name: string;
        slug: string;
        title: string | null;
        capabilities: string | null;
        scope: AgentScope;
    };
    model: {
        aiProviderId: string | null;
        modelId: string | null;
        maxSkillContextTokens: number;
    };
    runtime: {
        permissions: AgentPermissions;
        targets?: AgentTarget[] | null;
        heartbeatCadence: string | null;
        idleBehavior: AgentIdleBehavior;
        pauseAfterFailures: number;
    };
    avatar: {
        mode: AgentAvatarMode;
        icon: string | null;
        imageUploadId: string | null;
    };
    files: {
        soulMd: string | null;
        agentsMd: string | null;
        heartbeatMd: string | null;
        toolsMd: string | null;
        agentYml: string | null;
    };
    skillBindings: Array<{
        skillSlug: string;
        priority: number;
        overrides?: Record<string, unknown>;
    }>;
    budget: Array<{
        intervalUnit: string;
        intervalCount: number;
        capCents: number | null;
        currency: string;
    }>;
}

export type AgentImportConflictMode = 'skip' | 'overwrite' | 'rename';

export interface AgentImportOptions {
    onConflict?: AgentImportConflictMode;
    overrideScope?: AgentScope;
    missionId?: string | null;
    ideaId?: string | null;
    workId?: string | null;
}

export interface AgentImportResult {
    created: Agent;
    conflictResolution: 'none' | 'skipped' | 'overwritten' | 'renamed';
    originalSlug: string;
    finalSlug: string;
    /** Parts of the file that were left out, one sentence each. */
    warnings?: string[];
    /** The same parts by name. An older API sends no names, and warned about the schedule only. */
    leftOut?: Array<'schedule' | 'memberships'>;
}

/**
 * Wave 10 prebuilt agent-template catalog row as served by
 * `GET /api/agents/templates` (in-code marketing/sales/ops presets).
 * Wave 11 consumes `suggestedRoles` to surface 2-3 suggestions on the
 * onboarding "What do you do" step.
 */
export interface AgentTemplateSummary {
    slug: string;
    name: string;
    title: string;
    category: string;
    description: string;
    capabilities: string;
    suggestedSkills: string[];
    suggestedPipeline: string | null;
    suggestedRoles: string[];
}

/** The optional body of `POST /api/agents/:id/pause`. */
export interface PauseAgentInput {
    /** Why it is paused, at most `AGENT_HALT_NOTE_MAX` characters. */
    note?: string;
    /** Also ask the runs in progress to stop. Without it they finish. */
    stopInFlight?: boolean;
}

/** `alreadyPaused` = it was paused before this request, and that pause keeps its note. */
export type PausedAgent = Agent & { alreadyPaused?: boolean };

/** `releasedCount` = how many held runs this resume let through. */
export type ResumedAgent = Agent & { releasedCount?: number };

function buildQuery(q: ListAgentsQuery = {}): string {
    const params = new URLSearchParams();
    if (q.scope) params.set('scope', q.scope);
    if (q.status) params.set('status', q.status);
    if (q.statuses?.length) params.set('statuses', q.statuses.join(','));
    if (q.missionId) params.set('missionId', q.missionId);
    if (q.ideaId) params.set('ideaId', q.ideaId);
    if (q.workId) params.set('workId', q.workId);
    if (q.assignedWorkId) params.set('assignedWorkId', q.assignedWorkId);
    if (q.assignedIdeaId) params.set('assignedIdeaId', q.assignedIdeaId);
    if (q.search) params.set('search', q.search);
    if (q.limit !== undefined) params.set('limit', String(q.limit));
    if (q.offset !== undefined) params.set('offset', String(q.offset));
    if (q.view && q.view !== 'mine') params.set('view', q.view);
    const s = params.toString();
    return s ? `?${s}` : '';
}

/** The zone the counted scorecard metrics fall back to when the account has none. */
function browserTimezoneQuery(browserTimezone?: string | null): string {
    if (!browserTimezone) return '';
    return `?${new URLSearchParams({ browserTz: browserTimezone })}`;
}

export const agentsAPI = {
    async list(query: ListAgentsQuery = {}): Promise<ListAgentsResponse> {
        return serverFetch<ListAgentsResponse>(`/agents${buildQuery(query)}`, { method: 'GET' });
    },

    async get(id: string, browserTimezone?: string | null): Promise<Agent | null> {
        return nullIfNotThere(
            serverFetch<Agent>(`/agents/${id}${browserTimezoneQuery(browserTimezone)}`, {
                method: 'GET',
            }),
        );
    },

    /**
     * {@link get} that tells a 404 (`missing`: deleted, or no longer the caller's)
     * from a read that failed (`unknown`), for a caller that must not throw.
     */
    async lookup(
        id: string,
    ): Promise<{ status: 'found'; agent: Agent } | { status: 'missing' } | { status: 'unknown' }> {
        try {
            const agent = await serverFetch<Agent>(`/agents/${encodeURIComponent(id)}`, {
                method: 'GET',
            });
            return { status: 'found', agent };
        } catch (error) {
            return error instanceof ApiResponseError && error.statusCode === 404
                ? { status: 'missing' }
                : { status: 'unknown' };
        }
    },

    /** Wave 10 — list the prebuilt agent-template catalog. */
    async listTemplates(): Promise<{ data: AgentTemplateSummary[] }> {
        return serverFetch<{ data: AgentTemplateSummary[] }>('/agents/templates', {
            method: 'GET',
        });
    },

    /**
     * Wave 10 — create MY Agent from a prebuilt template (DRAFT,
     * review-before-act guardrails). Body fields are optional placement
     * overrides; the onboarding suggestion flow passes none.
     */
    async createFromTemplate(slug: string): Promise<Agent> {
        return serverMutation<Agent>({
            endpoint: `/agents/from-template/${encodeURIComponent(slug)}`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async create(input: CreateAgentInput): Promise<Agent> {
        return serverMutation<Agent>({
            endpoint: '/agents',
            data: input,
            method: 'POST',
            wrapInData: false,
        });
    },

    async update(
        id: string,
        input: UpdateAgentInput,
        browserTimezone?: string | null,
    ): Promise<Agent> {
        return serverMutation<Agent>({
            endpoint: `/agents/${id}${browserTimezoneQuery(browserTimezone)}`,
            data: input,
            method: 'PATCH',
            wrapInData: false,
        });
    },

    /**
     * Assign an existing Agent to a Mission / Idea / Work.
     * Idempotent, and single-target on purpose so the caller never has to
     * read-modify-write the Agent's whole `targets` array.
     */
    async addTarget(id: string, target: { type: 'mission' | 'idea' | 'work'; id: string }) {
        return serverMutation<Agent>({
            endpoint: `/agents/${id}/targets`,
            data: target,
            method: 'POST',
            wrapInData: false,
        });
    },

    /** Inverse of `addTarget` — also idempotent. */
    async removeTarget(id: string, target: { type: 'mission' | 'idea' | 'work'; id: string }) {
        return serverMutation<Agent>({
            endpoint: `/agents/${id}/targets/${target.type}/${target.id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    /**
     * PUT semantics — replaces the whole guardrails policy;
     * `null` clears back to the default queue-everything posture.
     */
    async updateGuardrails(id: string, guardrails: AgentGuardrails | null): Promise<Agent> {
        return serverMutation<Agent>({
            endpoint: `/agents/${id}/guardrails`,
            data: { guardrails },
            method: 'PUT',
            wrapInData: false,
        });
    },

    async archive(id: string): Promise<{ archived?: true; deleted?: true }> {
        return serverMutation<{ archived?: true; deleted?: true }>({
            endpoint: `/agents/${id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    /** Inverse of `archive` — restores an archived Agent as PAUSED. */
    async unarchive(id: string): Promise<Agent> {
        return serverMutation<Agent>({
            endpoint: `/agents/${id}/unarchive`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async deleteHard(id: string): Promise<{ archived?: true; deleted?: true }> {
        return serverMutation<{ archived?: true; deleted?: true }>({
            endpoint: `/agents/${id}?hard=true`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    async pause(id: string, input: PauseAgentInput = {}): Promise<PausedAgent> {
        return serverMutation<PausedAgent>({
            endpoint: `/agents/${id}/pause`,
            data: input,
            method: 'POST',
            wrapInData: false,
        });
    },

    async resume(id: string): Promise<ResumedAgent> {
        return serverMutation<ResumedAgent>({
            endpoint: `/agents/${id}/resume`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** Who the Agent is, what it is doing and why it is not, in one read. */
    async getIdentity(id: string): Promise<AgentIdentityDto> {
        return serverFetch<AgentIdentityDto>(`/agents/${encodeURIComponent(id)}/identity`, {
            method: 'GET',
        });
    },

    /**
     * Live status of several Agents at once. The API refuses a longer list
     * than {@link AGENT_STATUS_BATCH_MAX}, so one is read in parts. An Agent
     * that is not the caller's own is absent from the answer.
     */
    async getStatuses(ids: readonly string[]): Promise<AgentStatusDto[]> {
        const parts: string[][] = [];
        for (let start = 0; start < ids.length; start += AGENT_STATUS_BATCH_MAX) {
            parts.push(ids.slice(start, start + AGENT_STATUS_BATCH_MAX));
        }
        const answers = await Promise.all(
            parts.map((part) =>
                serverFetch<{ statuses: AgentStatusDto[] }>(
                    `/agents/status?ids=${encodeURIComponent(part.join(','))}`,
                    { method: 'GET' },
                ),
            ),
        );
        return answers.flatMap((answer) => answer.statuses);
    },

    /** The runs waiting for a stopped Agent, in the order a resume releases them. */
    async listHeld(id: string): Promise<AgentHeldWorkDto> {
        return serverFetch<AgentHeldWorkDto>(`/agents/${encodeURIComponent(id)}/held`, {
            method: 'GET',
        });
    },

    async readFile(id: string, name: AgentFileName): Promise<AgentFileBody> {
        return serverFetch<AgentFileBody>(`/agents/${id}/files/${name}`, { method: 'GET' });
    },

    async writeFile(
        id: string,
        name: AgentFileName,
        body: string,
        expectedHash?: string,
        /** The replaced text stays a version of its own. */
        keepReplaced?: boolean,
    ): Promise<{ newHash: string }> {
        return serverMutation<{ newHash: string }>({
            endpoint: `/agents/${id}/files/${name}`,
            data: { body, expectedHash, keepReplaced },
            method: 'PUT',
            wrapInData: false,
        });
    },

    async readContextLoad(id: string): Promise<AgentContextLoad> {
        return serverFetch<AgentContextLoad>(`/agents/${id}/context-load`);
    },

    async listFileVersions(
        id: string,
        name: AgentFileName,
        offset: number,
    ): Promise<AgentFileVersionPage> {
        return serverFetch<AgentFileVersionPage>(
            `/agents/${id}/files/${name}/revisions?offset=${offset}`,
            { method: 'GET' },
        );
    },

    async readFileVersion(
        id: string,
        name: AgentFileName,
        versionId: string,
    ): Promise<AgentFileVersionText> {
        return serverFetch<AgentFileVersionText>(
            `/agents/${id}/files/${name}/revisions/${versionId}`,
            { method: 'GET' },
        );
    },

    /** Keep a text among the versions without making it the text of the file. */
    async keepFileVersion(id: string, name: AgentFileName, body: string): Promise<{ kept: true }> {
        return serverMutation<{ kept: true }>({
            endpoint: `/agents/${id}/files/${name}/revisions`,
            data: { body },
            method: 'POST',
            wrapInData: false,
        });
    },

    async restoreFileVersion(
        id: string,
        name: AgentFileName,
        versionId: string,
    ): Promise<RestoredAgentFile> {
        return serverMutation<RestoredAgentFile>({
            endpoint: `/agents/${id}/files/${name}/revisions/${versionId}/restore`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** The Agent as a file that may leave the workspace: without any id of it. */
    async exportOne(id: string): Promise<AgentExportEnvelope> {
        return serverFetch<AgentExportEnvelope>(
            `/agents/${encodeURIComponent(id)}/export?portable=true`,
            { method: 'GET' },
        );
    },

    async importOne(
        envelope: AgentExportEnvelope,
        options: AgentImportOptions = {},
    ): Promise<AgentImportResult> {
        const params = new URLSearchParams();
        if (options.onConflict) params.set('onConflict', options.onConflict);
        if (options.overrideScope) params.set('scope', options.overrideScope);
        if (options.missionId) params.set('missionId', options.missionId);
        if (options.ideaId) params.set('ideaId', options.ideaId);
        if (options.workId) params.set('workId', options.workId);
        const qs = params.toString();
        return serverMutation<AgentImportResult>({
            endpoint: `/agents/import${qs ? `?${qs}` : ''}`,
            data: envelope as unknown as Record<string, unknown>,
            method: 'POST',
            wrapInData: false,
        });
    },

    /**
     * Run orchestration (Wave 4 M4) — the Sessions list: every AgentRun
     * of the acting user across all Agents/Works, filterable + paginated
     * (`GET /api/agents/runs`). Rows carry telemetry (currentActivity /
     * totalTokens / costCents), quality-gate columns (gateStatus /
     * resolvedChecks / checkResults) and terminal lifecycle columns for
     * the attach link.
     */
    async listSessions(query: ListRunSessionsQuery = {}): Promise<{
        data: AgentRunSession[];
        meta: { total: number; limit: number; offset: number };
    }> {
        const params = new URLSearchParams();
        if (query.status) params.set('status', query.status);
        if (query.workId) params.set('workId', query.workId);
        if (query.agentId) params.set('agentId', query.agentId);
        if (query.taskId) params.set('taskId', query.taskId);
        if (query.kind) params.set('kind', query.kind);
        if (query.limit != null) params.set('limit', String(query.limit));
        if (query.offset != null) params.set('offset', String(query.offset));
        const qs = params.toString();
        return serverFetch(`/agents/runs${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    // ── Agent Collaborators — sub-agent delegation allow-list ──

    /**
     * Every OTHER agent of the owner as a collaborator candidate, each
     * carrying its configured/enabled allow-list state for this parent.
     */
    async listCollaborators(id: string): Promise<{ data: AgentCollaboratorCandidate[] }> {
        return serverFetch<{ data: AgentCollaboratorCandidate[] }>(`/agents/${id}/collaborators`, {
            method: 'GET',
        });
    },

    /**
     * Session detail (Feature K) — the drill-in behind each Sessions row
     * (`GET /api/agents/runs/:runId/detail`): full session projection +
     * message/tool-call/file counts + one cursor page of the captured
     * timeline + the touched-file list. Addressed by runId alone; the
     * API scopes by the acting user (cross-user runs 404).
     */
    async getSessionDetail(
        runId: string,
        query: SessionDetailQuery = {},
    ): Promise<AgentRunSessionDetail> {
        const params = new URLSearchParams();
        if (query.cursor) params.set('cursor', query.cursor);
        if (query.limit != null) params.set('limit', String(query.limit));
        const qs = params.toString();
        return serverFetch(`/agents/runs/${runId}/detail${qs ? `?${qs}` : ''}`, {
            method: 'GET',
        });
    },

    /** Idempotent upsert of one collaborator rule's `enabled` toggle. */
    async setCollaborator(
        id: string,
        collaboratorAgentId: string,
        enabled: boolean,
    ): Promise<{ agentId: string; collaboratorAgentId: string; enabled: boolean }> {
        return serverMutation({
            endpoint: `/agents/${id}/collaborators/${collaboratorAgentId}`,
            data: { enabled },
            method: 'PUT',
            wrapInData: false,
        });
    },

    /** Remove the rule entirely (back to unconfigured). Idempotent. */
    async removeCollaborator(
        id: string,
        collaboratorAgentId: string,
    ): Promise<{ removed: boolean }> {
        return serverMutation({
            endpoint: `/agents/${id}/collaborators/${collaboratorAgentId}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    // FU-2 + FU-4 — runtime surfaces.
    async listRuns(
        id: string,
        opts: { limit?: number; offset?: number } = {},
    ): Promise<{
        data: Array<{
            id: string;
            status: AgentRunSessionStatus;
            triggerKind: string;
            startedAt: string | null;
            finishedAt: string | null;
            durationMs: number | null;
            summary: string | null;
            errorMessage: string | null;
            taskId: string | null;
            createdAt: string;
        }>;
        meta: { total: number; limit: number; offset: number };
    }> {
        const params = new URLSearchParams();
        if (opts.limit != null) params.set('limit', String(opts.limit));
        if (opts.offset != null) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return serverFetch(`/agents/${id}/runs${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    // Lifecycle events (paused / resumed / created / …) for the
    // activity feed — interleaved with runs client-side.
    async listEvents(
        id: string,
        opts: { limit?: number; offset?: number } = {},
    ): Promise<{
        data: Array<{
            id: string;
            actionType: string;
            details: Record<string, unknown> | null;
            createdAt: string;
        }>;
        meta: { total: number; limit: number; offset: number };
    }> {
        const params = new URLSearchParams();
        if (opts.limit != null) params.set('limit', String(opts.limit));
        if (opts.offset != null) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return serverFetch(`/agents/${id}/events${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    // FU-4 follow-up — full run detail incl. the structured step logs
    // written to `agent_run_logs` during the run (previously write-only).
    async getRun(
        id: string,
        runId: string,
    ): Promise<{
        id: string;
        status: string;
        triggerKind: string;
        startedAt: string | null;
        finishedAt: string | null;
        durationMs: number | null;
        summary: string | null;
        errorMessage: string | null;
        taskId: string | null;
        chatMessageId: string | null;
        memorySessionId: string | null;
        createdAt: string;
        logs: Array<{
            id: string;
            level: 'INFO' | 'WARN' | 'ERROR';
            step: string;
            message: string;
            metadata: Record<string, unknown> | null;
            createdAt: string;
        }>;
    }> {
        return serverFetch(`/agents/${id}/runs/${runId}`, { method: 'GET' });
    },

    /**
     * Capabilities tab — the composed read behind `/agents/[id]/capabilities`:
     * tool catalog + resolved tool-grant chain + effective per-tool decision
     * + permissions + init script, in one request.
     */
    async getCapabilities(id: string): Promise<AgentCapabilitiesPayload> {
        return serverFetch<AgentCapabilitiesPayload>(`/agents/${id}/capabilities`, {
            method: 'GET',
        });
    },

    async listSkills(id: string): Promise<{
        data: Array<{
            bindingId: string;
            priority: number;
            targetType: string;
            skill: { id: string; slug: string; title: string; version: string };
        }>;
    }> {
        return serverFetch(`/agents/${id}/skills`, { method: 'GET' });
    },

    async getBudget(id: string): Promise<AgentBudgetSnapshot> {
        return serverFetch(`/agents/${id}/budget`, { method: 'GET' });
    },

    /** Sets the Agent's spending cap in cents; `null` removes it. Answers the new snapshot. */
    async setBudget(id: string, capCents: number | null): Promise<AgentBudgetSnapshot> {
        return serverMutation<AgentBudgetSnapshot>({
            endpoint: `/agents/${id}/budget`,
            data: { capCents },
            method: 'PUT',
            wrapInData: false,
        });
    },

    /**
     * Puts this Agent on a Task and starts its run (`assigned` is missing from an older API, which
     * only starts the run). `queued` when the run waits: the Agent is paused, or too many runs are
     * going on.
     */
    async assignTask(
        id: string,
        taskId: string,
    ): Promise<{ runId: string; assigned?: boolean; queued?: boolean; queuedReason?: string }> {
        return serverMutation({
            endpoint: `/agents/${id}/assign-task`,
            data: { taskId },
            method: 'POST',
            wrapInData: false,
        });
    },

    async runNow(id: string): Promise<{ outcome: string; runId?: string; reason?: string }> {
        return serverMutation({
            endpoint: `/agents/${id}/run-now`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** What run-now would send. Calls no model and starts no run. */
    async previewPrompt(id: string): Promise<AgentPromptPreview> {
        return serverMutation({
            endpoint: `/agents/${id}/dry-run`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async cancelRun(
        id: string,
        runId: string,
    ): Promise<{ cancelled: boolean; previousStatus?: string }> {
        return serverMutation({
            endpoint: `/agents/${id}/runs/${runId}/cancel`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    // ── Run controls (Wave 4 M5) ──
    // steer / interrupt / resume. "Stop" is the existing `cancelRun` above —
    // deliberately not duplicated here.

    async steerRun(id: string, runId: string, message: string): Promise<RunSteerResponse> {
        return serverMutation({
            endpoint: `/agents/${id}/runs/${runId}/steer`,
            data: { message },
            method: 'POST',
            wrapInData: false,
        });
    },

    async interruptRun(id: string, runId: string): Promise<RunInterruptResponse> {
        return serverMutation({
            endpoint: `/agents/${id}/runs/${runId}/interrupt`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async resumeRun(
        id: string,
        runId: string,
        message?: string | null,
    ): Promise<RunResumeResponse> {
        return serverMutation({
            endpoint: `/agents/${id}/runs/${runId}/resume`,
            data: message && message.trim().length > 0 ? { message: message.trim() } : {},
            method: 'POST',
            wrapInData: false,
        });
    },

    // Agent attachment surface — list/add/remove `AgentAttachment` rows.
    // Mirrors `missionsAPI.{list,add,remove}Attachment` and
    // `workProposalsAPI.{list,add,remove}Attachment` so the
    // PromptComposer-driven creates can attach uniformly.
    async listAttachments(id: string): Promise<AgentAttachmentRow[]> {
        return serverFetch<AgentAttachmentRow[]>(`/agents/${id}/attachments`, {
            method: 'GET',
        });
    },

    async addAttachment(
        id: string,
        uploadId: string,
        filename?: string,
    ): Promise<AgentAttachmentRow> {
        return serverMutation<AgentAttachmentRow>({
            endpoint: `/agents/${id}/attachments`,
            data: { uploadId, filename },
            method: 'POST',
            wrapInData: false,
        });
    },

    async removeAttachment(id: string, attachmentId: string): Promise<{ deleted: true }> {
        return serverMutation<{ deleted: true }>({
            endpoint: `/agents/${id}/attachments/${attachmentId}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};

/**
 * `GET` / `PUT /agents/:id/budget`. With a cap, the period and spend are the
 * ones runs are checked against; without one (`capCents` and `intervalUnit`
 * null), the last 30 days.
 */
export interface AgentBudgetSnapshot {
    currentSpendCents: number;
    capCents: number | null;
    /** Absent from an API that predates the writable cap. */
    intervalUnit?: 'hour' | 'day' | 'week' | 'month' | null;
    periodStart: string;
    periodEnd: string;
    currency: string;
}

/** Row shape returned by `/agents/:id/attachments`. */
export interface AgentAttachmentRow {
    readonly id: string;
    readonly agentId: string;
    readonly uploadId: string;
    readonly createdAt: string;
    // Joined `user_uploads` metadata — present on list responses (the
    // API enriches rows server-side) so attachment tiles can render
    // type-aware icons after a refresh; absent on add responses, where
    // the client already knows the file it just uploaded.
    readonly filename?: string | null;
    readonly mimeType?: string | null;
    readonly sizeBytes?: number | null;
    /** API-routed serve URL (`/api/uploads/<userId>/<hash>.<ext>`). */
    readonly url?: string | null;
}
