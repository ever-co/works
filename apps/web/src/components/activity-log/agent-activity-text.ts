import type { ActivityLogEntry } from '@/lib/api/activity-log';

/**
 * What an Agent's activity row says, read from its type and details. Its stored summary is English,
 * and older ones name the Agent by its id and the type by its code, so the Log says it itself: the
 * Agent's name and what happened. A type this file does not know answers `null`, and the row keeps
 * its stored summary.
 */

/** The names the Agent's own Activity tab has, under `dashboard.agentsPage.activity.events`. */
export type AgentEventKey =
    | 'created'
    | 'paused'
    | 'resumed'
    | 'archived'
    | 'unarchived'
    | 'updated'
    | 'exported'
    | 'imported'
    | 'budgetExceeded'
    | 'blockedOnCredential'
    | 'runHeld'
    | 'runsReleased'
    | 'runCancelled'
    | 'runTriggered'
    | 'taskAssigned'
    | 'collaboratorEnabled'
    | 'collaboratorDisabled'
    | 'collaboratorRemoved';

type PlainRowKey =
    | 'deleted'
    | 'runStarted'
    | 'runFinished'
    | 'runFailed'
    | 'scheduledRunFinished'
    | 'scheduledRunFailed'
    | 'schedulePaused'
    | 'scheduleResumed';

export type AgentActivityPhrase =
    | { from: 'events'; key: AgentEventKey }
    | { from: 'rows'; key: PlainRowKey }
    | { from: 'rows'; key: 'fileEdited' | 'fileNotSaved'; file: string }
    | { from: 'rows'; key: 'skillUsed'; skill: string };

export type AgentActivityRow = Pick<ActivityLogEntry, 'actionType' | 'details'>;

const EVENT_KEYS: Record<string, AgentEventKey> = {
    agent_created: 'created',
    agent_paused: 'paused',
    agent_resumed: 'resumed',
    agent_archived: 'archived',
    agent_unarchived: 'unarchived',
    agent_updated: 'updated',
    agent_exported: 'exported',
    agent_imported: 'imported',
    agent_budget_exceeded: 'budgetExceeded',
    agent_blocked_on_credential: 'blockedOnCredential',
    agent_run_held: 'runHeld',
    agent_runs_released: 'runsReleased',
    agent_run_cancelled: 'runCancelled',
    agent_run_triggered: 'runTriggered',
    agent_task_assigned: 'taskAssigned',
    agent_collaborator_enabled: 'collaboratorEnabled',
    agent_collaborator_disabled: 'collaboratorDisabled',
    agent_collaborator_removed: 'collaboratorRemoved',
};

const ROW_KEYS: Record<string, PlainRowKey> = {
    agent_deleted: 'deleted',
    agent_run_started: 'runStarted',
    agent_run_completed: 'runFinished',
    agent_run_failed: 'runFailed',
    agent_heartbeat_completed: 'scheduledRunFinished',
    agent_heartbeat_failed: 'scheduledRunFailed',
    schedule_paused: 'schedulePaused',
    schedule_resumed: 'scheduleResumed',
};

const FILE_KEYS: Record<string, 'fileEdited' | 'fileNotSaved'> = {
    agent_file_edited: 'fileEdited',
    agent_file_reverted: 'fileNotSaved',
};

function filledText(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    return value.trim().length > 0 ? value : null;
}

function filePhrase(row: AgentActivityRow): AgentActivityPhrase | null {
    const file = filledText(row.details?.name);
    const isAboutAgent = filledText(row.details?.agentId) !== null;
    if (file === null || !isAboutAgent) {
        return null;
    }
    return { from: 'rows', key: FILE_KEYS[row.actionType], file };
}

function skillPhrase(row: AgentActivityRow): AgentActivityPhrase | null {
    const skill = filledText(row.details?.skillSlug);
    if (skill === null) {
        return null;
    }
    return { from: 'rows', key: 'skillUsed', skill };
}

export function agentActivityPhrase(row: AgentActivityRow): AgentActivityPhrase | null {
    const { actionType } = row;
    if (Object.hasOwn(FILE_KEYS, actionType)) {
        return filePhrase(row);
    }
    if (row.details?.resourceType !== 'agent') {
        return null;
    }
    if (actionType === 'skill_invoked') {
        return skillPhrase(row);
    }
    if (Object.hasOwn(EVENT_KEYS, actionType)) {
        return { from: 'events', key: EVENT_KEYS[actionType] };
    }
    if (Object.hasOwn(ROW_KEYS, actionType)) {
        return { from: 'rows', key: ROW_KEYS[actionType] };
    }
    return null;
}
