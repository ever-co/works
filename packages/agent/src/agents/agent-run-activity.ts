import { agentActivitySummary } from '../activity-log/agent-activity-summary';
import { ATTENTION_REASON_STALE_PARKED } from '../database/repositories/agent-run.repository';
import {
    ActivityActionType,
    ActivityStatus,
    type CreateActivityLogDto,
} from '../entities/activity-log.types';
import type { Agent } from '../entities/agent.entity';
import type { AgentRun, AgentRunTriggerKind } from '../entities/agent-run.entity';

/** What the activity list says about a run (AW-04 FR-53 to FR-56). */

export type RunActivityEnd = 'completed' | 'failed' | 'stopped';
export type RunActivityPhase = 'started' | RunActivityEnd;

/** What a record needs of the run it is about. */
export interface RunActivitySubject {
    id: string;
    triggerKind: AgentRunTriggerKind;
    taskId?: string | null;
}

const RUN_ACTIVITY: Record<RunActivityPhase, { actionType: ActivityActionType; words: string }> = {
    started: { actionType: ActivityActionType.AGENT_RUN_STARTED, words: 'started a run' },
    completed: { actionType: ActivityActionType.AGENT_RUN_COMPLETED, words: 'finished a run' },
    failed: { actionType: ActivityActionType.AGENT_RUN_FAILED, words: 'had a run fail' },
    stopped: { actionType: ActivityActionType.AGENT_RUN_CANCELLED, words: 'had a run cancelled' },
};

/** Room for a database that rounds the times it stores. */
const RUN_ENTRY_SLACK_MS = 60_000;

/** A run has no request that says whose it is: the person and the Organization are the Agent's. */
export function runActivityEntry(
    agent: Agent,
    run: RunActivitySubject,
    phase: RunActivityPhase,
    details: Record<string, unknown> = {},
): CreateActivityLogDto {
    const { actionType, words } = RUN_ACTIVITY[phase];
    return {
        userId: agent.userId,
        tenantId: agent.tenantId ?? null,
        organizationId: agent.organizationId ?? null,
        actorKind: 'agent',
        actorAgentId: agent.id,
        actorLabel: agent.name,
        action: actionType,
        actionType,
        status: phase === 'failed' ? ActivityStatus.FAILED : ActivityStatus.COMPLETED,
        summary: `${agent.name} ${words}`,
        details: {
            ...details,
            runId: run.id,
            triggerKind: run.triggerKind,
            ...(run.taskId ? { taskId: run.taskId } : {}),
            resourceType: 'agent',
            resourceId: agent.id,
        },
    };
}

/** A scheduled run has record types of its own, which the schedules read. */
export function scheduledRunEndEntry(
    agent: Agent,
    run: AgentRun,
    end: 'completed' | 'failed',
): CreateActivityLogDto {
    const failed = end === 'failed';
    const actionType = failed
        ? ActivityActionType.AGENT_HEARTBEAT_FAILED
        : ActivityActionType.AGENT_HEARTBEAT_COMPLETED;
    const outcome = failed ? { errorMessage: run.errorMessage } : { summary: run.summary };
    return {
        userId: agent.userId,
        tenantId: agent.tenantId ?? null,
        organizationId: agent.organizationId ?? null,
        action: actionType,
        actionType,
        status: failed ? ActivityStatus.FAILED : ActivityStatus.COMPLETED,
        summary: agentActivitySummary(actionType, agent.name),
        details: { runId: run.id, ...outcome, resourceType: 'agent', resourceId: agent.id },
    };
}

/**
 * How a run ended, read from its own row; `null` while it has not.
 *
 * A run a person asked to stop, and one the sweeper parked half-way, both read
 * `completed`, because their work so far is kept. Neither finished.
 */
export function runEndOf(run: AgentRun): RunActivityEnd | null {
    if (run.status === 'cancelled') return 'stopped';
    if (run.status === 'failed') return 'failed';
    if (run.status !== 'completed') return null;
    const wasParked = run.attentionReason === ATTENTION_REASON_STALE_PARKED;
    return run.interruptRequested || wasParked ? 'stopped' : 'completed';
}

/** No record of a run is older than the run. */
export function earliestEntryOf(run: Pick<AgentRun, 'createdAt'> | null): Date | undefined {
    if (!run?.createdAt) return undefined;
    const created = new Date(run.createdAt).getTime();
    return new Date(created - RUN_ENTRY_SLACK_MS);
}
