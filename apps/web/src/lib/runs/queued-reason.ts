import type { AgentStatus } from '@/lib/api/agents.shared';
import type { WorkMemberRole } from '@/lib/api/enums';
import { ROUTES } from '@/lib/constants';
import { canAccessSettings, canEdit } from '@/lib/permissions';

/** The sentences under `dashboard.queuedReason`. `other` says nothing about the reason. */
export type QueuedReasonKey =
    | 'concurrency'
    | 'credits'
    | 'allStopped'
    | 'agentPaused'
    | 'workPaused'
    | 'workBudget'
    | 'appChangesPaused'
    | 'other';

export interface QueuedReasonLink {
    /** Under `dashboard.queuedReason.links`. */
    labelKey: 'buyCredits' | 'openTheAgent' | 'openTheWork' | 'changeTheCap';
    href: string;
}

/** What the screen knows about the run. Nothing it leaves out becomes a link. */
export interface QueuedReasonContext {
    agentId?: string | null;
    /** `false` when the Agent runs again and only this run is still held. */
    isAgentPaused?: boolean;
    workId?: string | null;
    /** The person's own role in that Work. */
    workRole?: WorkMemberRole;
}

/**
 * The codes a run is parked with (`run-admission-chain.ts` of the agent package), by how they
 * begin: a code may carry a tail, such as `concurrency:3`.
 */
const KEY_BY_CODE_START: ReadonlyArray<readonly [start: string, key: QueuedReasonKey]> = [
    ['concurrency', 'concurrency'],
    ['insufficient-credits', 'credits'],
    ['kill-switch', 'allStopped'],
    ['agent-paused', 'agentPaused'],
    ['work-paused', 'workPaused'],
    ['work-budget', 'workBudget'],
    ['app-changes-paused', 'appChangesPaused'],
];

export function queuedReasonKey(
    code: string | null | undefined,
    context: QueuedReasonContext = {},
): QueuedReasonKey {
    const known = KEY_BY_CODE_START.find(([start]) => code?.startsWith(start));
    const key = known?.[1] ?? 'other';
    const isPauseOver = key === 'agentPaused' && context.isAgentPaused === false;
    if (isPauseOver) return 'other';
    return key;
}

/** An archived Agent holds its runs just as a paused one does. */
export function isPausedForRuns(status: AgentStatus): boolean {
    return status === 'paused' || status === 'archived';
}

/** A reason that belongs to the Work: only then is it worth asking for the person's role in it. */
export function isWorkReason(code: string | null | undefined): boolean {
    const key = queuedReasonKey(code);
    return key === 'workPaused' || key === 'workBudget';
}

/** Where this person can end the wait, or null when they can't. */
export function queuedReasonLink(
    key: QueuedReasonKey,
    context: QueuedReasonContext,
): QueuedReasonLink | null {
    const { agentId, workId, workRole } = context;
    if (key === 'credits') {
        return { labelKey: 'buyCredits', href: ROUTES.DASHBOARD_SETTINGS_BILLING };
    }
    if (key === 'agentPaused' && agentId) {
        return { labelKey: 'openTheAgent', href: ROUTES.DASHBOARD_AGENT(agentId) };
    }
    if (key === 'workPaused' && workId && canEdit(workRole)) {
        return { labelKey: 'openTheWork', href: ROUTES.DASHBOARD_WORK(workId) };
    }
    if (key === 'workBudget' && workId && canAccessSettings(workRole)) {
        return { labelKey: 'changeTheCap', href: ROUTES.DASHBOARD_WORK_SETTINGS_BUDGETS(workId) };
    }
    return null;
}
