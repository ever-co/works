'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type {
    AgentHeldWorkDto,
    AgentIdentityDto,
    AgentStatusDto,
    RecordListView,
} from '@ever-works/contracts';
import {
    agentsAPI,
    type Agent,
    type AgentAssignCandidate,
    type AgentBudgetSnapshot,
    type AgentExportEnvelope,
    type AgentPickerOption,
    type AgentGuardrails,
    type AgentImportOptions,
    type AgentImportResult,
    type CreateAgentInput,
    type UpdateAgentInput,
    type AgentFileName,
    type ListRunSessionsQuery,
    type PauseAgentInput,
    type ResumedAgent,
} from '@/lib/api/agents';
import { readAgentPlaces } from '@/lib/api/agent-places';
import {
    timeLimitInForce,
    type AgentTimeLimit,
    type RaiseTimeLimitResult,
    type TimedRunKind,
} from '@/components/agents/agent-time-limit.shared';
import { ApiResponseError } from '@/lib/api/server-api';
import type { AgentPlace, AgentPlaceScope } from '@/lib/agent-places';
import {
    AGENTS_LIST_PAGE_SIZE,
    agentsListQuery,
    parseAgentsListFilters,
    type AgentsListFilters,
} from '@/lib/agents-list-filters';
import type { AgentPromptPreview } from '@ever-works/contracts';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { requestBrowserTimezone } from '@/lib/request-browser-timezone';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 5. Server actions that
 * thin-wrap the agents API client so client components can call
 * write paths without leaking the server-only `serverFetch`
 * helpers. Each mutation invalidates the relevant page caches.
 */

// Security (authn): defense-in-depth auth guard for every agent
// Server Action — mirrors `ensureAuth()` in account-transfer.ts and the
// inline cookie check in api-keys.ts. The API tier is the final guard,
// but re-verifying identity at the web-action boundary closes the
// layered-defense gap so a confused-deputy / CSRF-style POST to a
// Server Action endpoint can't reach `agentsAPI.*` mutations without a
// valid session. `getAuthFromCookie` is React-`cache()`-wrapped, so the
// per-action call is deduplicated and cheap.
async function ensureAuth() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
    return user;
}

export async function createAgentAction(input: CreateAgentInput): Promise<Agent> {
    await ensureAuth();
    const created = await agentsAPI.create(input);
    revalidatePath('/agents');
    return created;
}

export async function updateAgentAction(id: string, input: UpdateAgentInput): Promise<Agent> {
    await ensureAuth();
    const updated = await saveAgent(id, input);
    revalidatePath('/agents');
    revalidatePath(`/agents/${id}`);
    return updated;
}

/** Null when the Agent, or its time limit, cannot be read. */
export async function getAgentTimeLimitAction(id: string): Promise<AgentTimeLimit | null> {
    const user = await ensureAuth();
    try {
        const agent = await agentsAPI.get(id);
        if (!agent?.runTimeLimitDefaults) return null;
        return {
            ownSeconds: agent.maxRunDurationSeconds ?? null,
            defaults: agent.runTimeLimitDefaults,
            // Only its owner edits an Agent; the API refuses everybody else.
            canEdit: agent.userId === user.id,
        };
    } catch {
        return null;
    }
}

/**
 * Give an Agent more time. Its limit is read again first: somebody may have
 * raised it since the page was opened, and that is never lowered here.
 */
export async function raiseAgentTimeLimitAction(
    id: string,
    kind: TimedRunKind,
    seconds: number,
): Promise<RaiseTimeLimitResult> {
    const limit = await getAgentTimeLimitAction(id);
    if (!limit) return { status: 'failed' };
    const inForce = timeLimitInForce(limit, kind);
    if (inForce >= seconds) return { status: 'unchanged', seconds: inForce };
    try {
        await agentsAPI.update(id, { maxRunDurationSeconds: seconds });
    } catch {
        return { status: 'failed' };
    }
    revalidatePath(`/agents/${id}`);
    return { status: 'raised', seconds };
}

async function saveAgent(id: string, input: UpdateAgentInput): Promise<Agent> {
    if (!input.scorecard) return agentsAPI.update(id, input);
    // The answer carries the counted metrics, so it needs the reader's zone.
    return agentsAPI.update(id, input, await requestBrowserTimezone());
}

/**
 * Agent Dispatch Guardrails — replace the whole policy (PUT
 * semantics); pass `null` to clear back to the default
 * queue-everything posture.
 */
export async function updateAgentGuardrailsAction(
    id: string,
    guardrails: AgentGuardrails | null,
): Promise<Agent> {
    await ensureAuth();
    const updated = await agentsAPI.updateGuardrails(id, guardrails);
    revalidatePath(`/agents/${id}`);
    return updated;
}

export async function pauseAgentAction(id: string): Promise<Agent> {
    await ensureAuth();
    const agent = await agentsAPI.pause(id);
    revalidatePath(`/agents/${id}`);
    revalidatePath('/agents');
    return agent;
}

/** Returned as data, not thrown: Next.js redacts Server Action error messages in production. */
export type PauseAgentWithNoteResult =
    { ok: true; alreadyPaused: boolean } | { ok: false; reason: 'noteLooksSecret' | 'failed' };

function isSecretRefusal(error: unknown): boolean {
    if (!(error instanceof ApiResponseError)) return false;
    return error.statusCode === 400 && /secret/i.test(error.message);
}

export async function pauseAgentWithNoteAction(
    id: string,
    input: PauseAgentInput,
): Promise<PauseAgentWithNoteResult> {
    await ensureAuth();
    try {
        const agent = await agentsAPI.pause(id, input);
        revalidatePath(`/agents/${id}`);
        revalidatePath('/agents');
        return { ok: true, alreadyPaused: agent.alreadyPaused === true };
    } catch (error) {
        const reason = isSecretRefusal(error) ? 'noteLooksSecret' : 'failed';
        return { ok: false, reason };
    }
}

export async function resumeAgentAction(id: string): Promise<ResumedAgent> {
    await ensureAuth();
    const agent = await agentsAPI.resume(id);
    revalidatePath(`/agents/${id}`);
    revalidatePath('/agents');
    return agent;
}

/** A poll, so nothing is revalidated; `null` = the read failed and the caller keeps what it has. */
export async function getAgentIdentityAction(id: string): Promise<AgentIdentityDto | null> {
    await ensureAuth();
    try {
        return await agentsAPI.getIdentity(id);
    } catch {
        return null;
    }
}

/** One read for a whole list of Agents. A poll like the one above, with the same `null`. */
export async function getAgentStatusesAction(
    ids: readonly string[],
): Promise<AgentStatusDto[] | null> {
    await ensureAuth();
    try {
        return await agentsAPI.getStatuses(ids);
    } catch {
        return null;
    }
}

/** `null` = the read failed, which is not the same as nothing being held. */
export async function listAgentHeldAction(id: string): Promise<AgentHeldWorkDto | null> {
    await ensureAuth();
    try {
        return await agentsAPI.listHeld(id);
    } catch {
        return null;
    }
}

export async function archiveAgentAction(id: string): Promise<{ archived?: true; deleted?: true }> {
    await ensureAuth();
    const res = await agentsAPI.archive(id);
    revalidatePath('/agents');
    // The archived tab gains a row on archive and loses one on hard
    // delete — both lists must be refetched, not just the catalog.
    revalidatePath('/agents/archived');
    return res;
}

export async function unarchiveAgentAction(id: string): Promise<Agent> {
    await ensureAuth();
    const agent = await agentsAPI.unarchive(id);
    revalidatePath('/agents');
    revalidatePath('/agents/archived');
    revalidatePath(`/agents/${id}`);
    return agent;
}

export async function deleteAgentHardAction(
    id: string,
): Promise<{ archived?: true; deleted?: true }> {
    await ensureAuth();
    const res = await agentsAPI.deleteHard(id);
    revalidatePath('/agents');
    revalidatePath('/agents/archived');
    return res;
}

/**
 * Discriminated result for the instruction-file autosave. EXPECTED
 * failures (parallel-edit etag conflict, validation rejects) are
 * returned as DATA, not thrown: Next.js redacts Server Action error
 * messages in production builds, so the editor's old
 * `/etag/i.test(err.message)` classification silently degraded every
 * conflict to the generic "Save failed" banner under `next start`
 * (it only ever worked in dev, where messages leak through). The
 * etag detection now happens HERE — server-side, where the API's
 * real message is still intact.
 */
export type WriteAgentFileResult =
    { ok: true; newHash: string } | { ok: false; conflict: boolean; message: string };

export async function writeAgentFileAction(
    id: string,
    name: AgentFileName,
    body: string,
    expectedHash?: string,
    keepReplaced?: boolean,
): Promise<WriteAgentFileResult> {
    await ensureAuth();
    try {
        const res = await agentsAPI.writeFile(id, name, body, expectedHash, keepReplaced);
        revalidatePath(`/agents/${id}/instructions`);
        return { ok: true, newHash: res.newHash };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, conflict: /etag/i.test(message), message };
    }
}

export type ExportAgentResult =
    { ok: true; file: AgentExportEnvelope } | { ok: false; reason: 'looksSecret' | 'failed' };

/** The Agent as a file for another workspace, or for a copy in this one. */
export async function exportAgentAction(id: string): Promise<ExportAgentResult> {
    await ensureAuth();
    try {
        return { ok: true, file: await agentsAPI.exportOne(id) };
    } catch (error) {
        return { ok: false, reason: isSecretRefusal(error) ? 'looksSecret' : 'failed' };
    }
}

export type ImportAgentRefusal =
    'nameTaken' | 'placeMissing' | 'looksSecret' | 'refused' | 'failed';

export type ImportAgentResult =
    | {
          ok: true;
          agentId: string;
          name: string;
          replaced: boolean;
          scheduleLeftOut: boolean;
          /** The teams of its Missions, Ideas and Works do not list the Agent as the file says. */
          teamsNotUpdated?: boolean;
          /** The name was taken, so this is a second Agent beside the one that has it. */
          renamed?: boolean;
      }
    | { ok: false; reason: ImportAgentRefusal };

const IMPORT_REFUSAL_OF_STATUS: Record<number, ImportAgentRefusal | undefined> = {
    400: 'refused',
    404: 'placeMissing',
    409: 'nameTaken',
    413: 'refused',
};

function importRefusalOf(error: unknown): ImportAgentRefusal {
    if (isSecretRefusal(error)) return 'looksSecret';
    if (!(error instanceof ApiResponseError)) return 'failed';
    return IMPORT_REFUSAL_OF_STATUS[error.statusCode] ?? 'failed';
}

function isScheduleLeftOut(result: AgentImportResult): boolean {
    if (result.leftOut) return result.leftOut.includes('schedule');
    return (result.warnings ?? []).length > 0;
}

export async function importAgentAction(
    envelope: AgentExportEnvelope,
    options: AgentImportOptions = {},
): Promise<ImportAgentResult> {
    await ensureAuth();
    try {
        const result = await agentsAPI.importOne(envelope, options);
        revalidatePath('/agents');
        revalidatePath(`/agents/${result.created.id}`);
        return {
            ok: true,
            agentId: result.created.id,
            name: result.created.name,
            replaced: result.conflictResolution === 'overwritten',
            scheduleLeftOut: isScheduleLeftOut(result),
            teamsNotUpdated: result.leftOut?.includes('memberships') ?? false,
            renamed: result.conflictResolution === 'renamed',
        };
    } catch (error) {
        return { ok: false, reason: importRefusalOf(error) };
    }
}

/** `null` = the read failed, which is not the same as having none. */
export async function listAgentPlacesAction(scope: AgentPlaceScope): Promise<AgentPlace[] | null> {
    await ensureAuth();
    try {
        return await readAgentPlaces(scope);
    } catch {
        return null;
    }
}

// FU-2 / FU-4 post-CI fix: client-side surfaces on `/agents/[id]/*`
// can't reach `agentsAPI` directly — it imports `'server-only'`. These
// thin actions wrap the runtime endpoints (listRuns / listSkills /
// getBudget / runNow / cancelRun) so the AgentActivityClient /
// AgentSkillsClient / AgentBudgetsClient client components stay clean.

/** One more than a picker shows at once, so it can tell "exactly 100" from "more than 100". */
const MOST_AGENT_OPTIONS = 101;

/**
 * Options for an Agent picker (the Task detail rail's "Agent" row).
 *
 * A projection, not the Agent DTO: only what a dropdown row renders
 * crosses the boundary. Archived Agents are dropped — they cannot pick up
 * work, so offering one would produce a Task that never runs. Read-only,
 * so no `revalidatePath`. `search` narrows the list to the Agents that match it.
 */
export async function listAgentOptionsAction(
    limit = 100,
    search?: string,
): Promise<AgentPickerOption[]> {
    await ensureAuth();
    const res = await agentsAPI.list({
        limit: Math.min(MOST_AGENT_OPTIONS, limit),
        ...(search ? { search } : {}),
    });
    return (res.data ?? []).filter((agent) => agent.status !== 'archived').map(toPickerOption);
}

function toPickerOption(agent: Agent): AgentPickerOption {
    return { id: agent.id, name: agent.name, slug: agent.slug, status: agent.status };
}

/**
 * The picker option of one Agent, also an archived one: a Task keeps the Agent it was given.
 * `null` when it is gone or could not be read.
 */
export async function findAgentOptionAction(id: string): Promise<AgentPickerOption | null> {
    await ensureAuth();
    const read = await agentsAPI.lookup(id);
    if (read.status !== 'found') return null;
    return toPickerOption(read.agent);
}

/** Returned as data: `null` = the read failed, and the list keeps the Agents it shows. */
export interface MoreAgents {
    agents: Agent[];
    total: number;
}

/** The next part of the Agents tab, with the same tab and filters as the part before it. */
export async function listMoreAgentsAction(
    view: RecordListView,
    filters: AgentsListFilters,
    offset: number,
): Promise<MoreAgents | null> {
    await ensureAuth();
    const query = agentsListQuery(parseAgentsListFilters(filters));
    try {
        const page = await agentsAPI.list({ ...query, view, limit: AGENTS_LIST_PAGE_SIZE, offset });
        return { agents: page.data, total: page.meta.total };
    } catch {
        return null;
    }
}

/** Bulk read matching the other Agent picker surfaces. */
const WORK_AGENT_CANDIDATE_LIMIT = 100;

/**
 * Candidates for the Work header's "Assign existing Agent" picker:
 * every Agent the caller owns that is not already on this Work.
 *
 * Scope is deliberately NOT filtered. Agents get created from wherever
 * the operator happened to be — most of them pinned to some Work — so
 * restricting the picker to tenant-scoped Agents hid nearly the whole
 * roster. What IS excluded: Agents already assigned here, Agents pinned
 * here by scope (they are on the Work already), and archived Agents,
 * dropped for the same reason the Task picker drops them — they can
 * never pick the work up.
 */
export async function listAssignableWorkAgentsAction(
    workId: string,
    search?: string,
): Promise<AgentAssignCandidate[]> {
    await ensureAuth();
    const trimmed = search?.trim();
    const [candidates, assigned] = await Promise.all([
        agentsAPI.list({
            limit: WORK_AGENT_CANDIDATE_LIMIT,
            ...(trimmed ? { search: trimmed } : {}),
        }),
        agentsAPI.list({ assignedWorkId: workId, limit: WORK_AGENT_CANDIDATE_LIMIT }),
    ]);
    const taken = new Set((assigned.data ?? []).map((agent) => agent.id));
    return (candidates.data ?? [])
        .filter(
            (agent) =>
                agent.status !== 'archived' &&
                !taken.has(agent.id) &&
                !(agent.scope === 'work' && agent.workId === workId),
        )
        .map((agent) => ({
            id: agent.id,
            name: agent.name,
            slug: agent.slug,
            title: agent.title,
            status: agent.status,
        }));
}

/**
 * Put an existing Agent on this Work / take it back off. Both are
 * idempotent server-side, so a double-click can't 409.
 */
export async function assignAgentToWorkAction(agentId: string, workId: string): Promise<Agent> {
    await ensureAuth();
    const agent = await agentsAPI.addTarget(agentId, { type: 'work', id: workId });
    revalidatePath(`/works/${workId}`, 'layout');
    revalidatePath(`/agents/${agentId}`);
    return agent;
}

export async function unassignAgentFromWorkAction(agentId: string, workId: string): Promise<Agent> {
    await ensureAuth();
    const agent = await agentsAPI.removeTarget(agentId, { type: 'work', id: workId });
    revalidatePath(`/works/${workId}`, 'layout');
    revalidatePath(`/agents/${agentId}`);
    return agent;
}

/**
 * Candidates for the Idea rail's "Assign existing Agent" picker — the
 * Idea mirror of `listAssignableWorkAgentsAction`, and deliberately the
 * same posture: scope is NOT filtered (Agents are created from wherever
 * the operator happened to be, so a scope filter hides most of the
 * roster), and what IS excluded is only what could never be a valid
 * pick — Agents already assigned to this Idea, Agents pinned here by
 * scope (they are on the Idea already), and archived Agents.
 */
export async function listAssignableIdeaAgentsAction(
    ideaId: string,
    search?: string,
): Promise<AgentAssignCandidate[]> {
    await ensureAuth();
    const trimmed = search?.trim();
    const [candidates, assigned] = await Promise.all([
        agentsAPI.list({
            limit: WORK_AGENT_CANDIDATE_LIMIT,
            ...(trimmed ? { search: trimmed } : {}),
        }),
        agentsAPI.list({ assignedIdeaId: ideaId, limit: WORK_AGENT_CANDIDATE_LIMIT }),
    ]);
    const taken = new Set((assigned.data ?? []).map((agent) => agent.id));
    return (candidates.data ?? [])
        .filter(
            (agent) =>
                agent.status !== 'archived' &&
                !taken.has(agent.id) &&
                !(agent.scope === 'idea' && agent.ideaId === ideaId),
        )
        .map((agent) => ({
            id: agent.id,
            name: agent.name,
            slug: agent.slug,
            title: agent.title,
            status: agent.status,
        }));
}

/**
 * Put an existing Agent on this Idea / take it back off. Both are
 * idempotent server-side, so a double-click can't 409.
 */
export async function assignAgentToIdeaAction(agentId: string, ideaId: string): Promise<Agent> {
    await ensureAuth();
    const agent = await agentsAPI.addTarget(agentId, { type: 'idea', id: ideaId });
    revalidatePath(`/ideas/${ideaId}`, 'layout');
    revalidatePath(`/agents/${agentId}`);
    return agent;
}

export async function unassignAgentFromIdeaAction(agentId: string, ideaId: string): Promise<Agent> {
    await ensureAuth();
    const agent = await agentsAPI.removeTarget(agentId, { type: 'idea', id: ideaId });
    revalidatePath(`/ideas/${ideaId}`, 'layout');
    revalidatePath(`/agents/${agentId}`);
    return agent;
}

export async function listAgentRunsAction(
    id: string,
    opts: { limit?: number; offset?: number } = {},
) {
    await ensureAuth();
    return agentsAPI.listRuns(id, opts);
}

export async function listAgentEventsAction(
    id: string,
    opts: { limit?: number; offset?: number } = {},
) {
    await ensureAuth();
    return agentsAPI.listEvents(id, opts);
}

export async function getAgentRunDetailAction(id: string, runId: string) {
    await ensureAuth();
    return agentsAPI.getRun(id, runId);
}

export async function listAgentSkillsAction(id: string) {
    await ensureAuth();
    return agentsAPI.listSkills(id);
}

export async function getAgentBudgetAction(id: string) {
    await ensureAuth();
    return agentsAPI.getBudget(id);
}

/** Returned as data, not thrown: Next.js redacts Server Action error messages in production. */
export type SetAgentBudgetCapResult =
    { ok: true; budget: AgentBudgetSnapshot } | { ok: false; message: string };

/** Sets the Agent's spending cap in cents, or removes it with `null`. */
export async function setAgentBudgetCapAction(
    id: string,
    capCents: number | null,
): Promise<SetAgentBudgetCapResult> {
    await ensureAuth();
    try {
        const budget = await agentsAPI.setBudget(id, capCents);
        revalidatePath(`/agents/${id}/budgets`);
        return { ok: true, budget };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, message };
    }
}

/**
 * `POST /agents/:id/run-now`. A refusal (paused, not active, no runtime) is
 * returned as data, not thrown: Next.js redacts Server Action error messages
 * in production, and the button shows the API's own reason.
 */
export type RunAgentNowResult =
    { ok: true; outcome: string; runId?: string; reason?: string } | { ok: false; message: string };

export async function runAgentNowAction(id: string): Promise<RunAgentNowResult> {
    await ensureAuth();
    try {
        const res = await agentsAPI.runNow(id);
        revalidatePath(`/agents/${id}/activity`);
        return { ok: true, ...res };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, message };
    }
}

export type PreviewAgentPromptResult = { ok: true; preview: AgentPromptPreview } | { ok: false };

/** `POST /agents/:id/dry-run`. A failure is data: the panel has its own line for it. */
export async function previewAgentPromptAction(id: string): Promise<PreviewAgentPromptResult> {
    await ensureAuth();
    try {
        const preview = await agentsAPI.previewPrompt(id);
        return { ok: true, preview };
    } catch {
        return { ok: false };
    }
}

export async function cancelAgentRunAction(id: string, runId: string) {
    await ensureAuth();
    const res = await agentsAPI.cancelRun(id, runId);
    revalidatePath(`/agents/${id}/activity`);
    return res;
}

/**
 * Run steering (Wave 4 M5) — the three run controls behind the Task-detail
 * buttons. "Stop" stays `cancelAgentRunAction` above.
 *
 * Errors are deliberately NOT swallowed: the API answers 409 when the control
 * does not apply to the run's state ("already finished", "not resumable"), and
 * that is exactly what the caller must show the user.
 */
export async function steerAgentRunAction(id: string, runId: string, message: string) {
    await ensureAuth();
    const res = await agentsAPI.steerRun(id, runId, message);
    revalidatePath(`/agents/${id}/activity`);
    return res;
}

export async function interruptAgentRunAction(id: string, runId: string) {
    await ensureAuth();
    const res = await agentsAPI.interruptRun(id, runId);
    revalidatePath(`/agents/${id}/activity`);
    return res;
}

export async function resumeAgentRunAction(id: string, runId: string, message?: string | null) {
    await ensureAuth();
    const res = await agentsAPI.resumeRun(id, runId, message ?? null);
    revalidatePath(`/agents/${id}/activity`);
    return res;
}

// Attachment actions — used by the PromptComposer-driven flow on
// /new (Agent chip). Lets the caller wire uploads to an Agent once
// we have its id.

export async function attachUploadToAgentAction(
    agentId: string,
    uploadId: string,
    filename?: string,
) {
    await ensureAuth();
    const row = await agentsAPI.addAttachment(agentId, uploadId, filename);
    revalidatePath(`/agents/${agentId}`);
    return row;
}

export async function detachAgentAttachmentAction(agentId: string, attachmentId: string) {
    await ensureAuth();
    const result = await agentsAPI.removeAttachment(agentId, attachmentId);
    revalidatePath(`/agents/${agentId}`);
    return result;
}

/**
 * Run orchestration (Wave 4 M4) — read-only refresh used by the Sessions
 * tab's polling hook. No revalidatePath on purpose — this is a poll, not
 * a mutation (same posture as `listTasksWithRunsAction`).
 */
export async function listRunSessionsAction(query: ListRunSessionsQuery = {}) {
    await ensureAuth();
    return agentsAPI.listSessions(query);
}

// ── Agent Collaborators — sub-agent delegation allow-list ──

/** Read-only refresh for the Collaborators tab (no revalidate — a poll). */
export async function listAgentCollaboratorsAction(agentId: string) {
    await ensureAuth();
    return agentsAPI.listCollaborators(agentId);
}

export async function setAgentCollaboratorAction(
    agentId: string,
    collaboratorAgentId: string,
    enabled: boolean,
) {
    await ensureAuth();
    const result = await agentsAPI.setCollaborator(agentId, collaboratorAgentId, enabled);
    revalidatePath(`/agents/${agentId}/collaborators`);
    return result;
}

export async function removeAgentCollaboratorAction(agentId: string, collaboratorAgentId: string) {
    await ensureAuth();
    const result = await agentsAPI.removeCollaborator(agentId, collaboratorAgentId);
    revalidatePath(`/agents/${agentId}/collaborators`);
    return result;
}

/**
 * Session detail (Feature K) — read used by the detail page's refresh
 * button, live-follow poll and timeline pagination. No revalidatePath —
 * a poll, not a mutation (same posture as `listRunSessionsAction`).
 */
export async function getRunSessionDetailAction(
    runId: string,
    query: { cursor?: string; limit?: number } = {},
) {
    await ensureAuth();
    return agentsAPI.getSessionDetail(runId, query);
}
