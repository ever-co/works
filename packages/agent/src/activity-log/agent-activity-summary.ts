import { ActivityActionType } from '../entities/activity-log.types';
import { referencedAgentId, storableActorLabel } from './feed-actor';
import { humanizeActionType } from './feed-narration';

/** What happened to the Agent, as the stored English summary says it after the Agent's name. */
const WHAT_HAPPENED: Readonly<Partial<Record<string, string>>> = {
    [ActivityActionType.AGENT_CREATED]: 'created',
    [ActivityActionType.AGENT_UPDATED]: 'settings changed',
    [ActivityActionType.AGENT_PAUSED]: 'paused',
    [ActivityActionType.AGENT_RESUMED]: 'resumed',
    [ActivityActionType.AGENT_ARCHIVED]: 'archived',
    [ActivityActionType.AGENT_UNARCHIVED]: 'taken out of the archive',
    [ActivityActionType.AGENT_DELETED]: 'deleted',
    [ActivityActionType.AGENT_EXPORTED]: 'exported',
    [ActivityActionType.AGENT_IMPORTED]: 'imported',
    [ActivityActionType.AGENT_BUDGET_EXCEEDED]: 'budget limit reached',
    [ActivityActionType.AGENT_HEARTBEAT_COMPLETED]: 'scheduled run finished',
    [ActivityActionType.AGENT_HEARTBEAT_FAILED]: 'scheduled run failed',
    [ActivityActionType.AGENT_RUN_TRIGGERED]: 'run requested',
    [ActivityActionType.AGENT_RUN_CANCELLED]: 'run cancelled',
    [ActivityActionType.AGENT_BLOCKED_ON_CREDENTIAL]: 'waiting for a credential',
    [ActivityActionType.AGENT_RUN_HELD]: 'run waits until the Agent is resumed',
    [ActivityActionType.AGENT_RUNS_RELEASED]: 'waiting runs started',
    [ActivityActionType.AGENT_TASK_ASSIGNED]: 'Task assigned',
    [ActivityActionType.AGENT_COLLABORATOR_ENABLED]: 'collaborator allowed',
    [ActivityActionType.AGENT_COLLABORATOR_DISABLED]: 'collaborator no longer allowed',
    [ActivityActionType.AGENT_COLLABORATOR_REMOVED]: 'collaborator removed',
    [ActivityActionType.SCHEDULE_PAUSED]: 'schedule paused',
    [ActivityActionType.SCHEDULE_RESUMED]: 'schedule resumed',
};

/** The parts of a record that say which Agent it is about. */
export interface AgentRecord {
    actorAgentId?: string | null;
    actorLabel?: string | null;
    details?: Record<string, unknown> | null;
}

/** `Agent Market Scout: paused`; without a name, `An Agent: paused`. */
export function agentSummaryLine(agentName: string | null | undefined, what: string): string {
    const name = storableActorLabel(agentName);
    const subject = name === null ? 'An Agent' : `Agent ${name}`;
    return `${subject}: ${what}`;
}

export function agentActivitySummary(
    actionType: string,
    agentName: string | null | undefined,
): string {
    const what = WHAT_HAPPENED[actionType] ?? typeInWords(actionType);
    return agentSummaryLine(agentName, what);
}

/** `agent_heartbeat_started` as "heartbeat started": the line names the Agent already. */
function typeInWords(actionType: string): string {
    return humanizeActionType(actionType)
        .toLowerCase()
        .replace(/^agent /, '');
}

/** The name a record kept of the Agent it is about, as it was when it was written. */
export function storedAgentName(record: AgentRecord): string | null {
    const named = storableActorLabel(record.details?.agentName);
    if (named !== null) return named;
    const agentId = referencedAgentId(record.details);
    const isActor = agentId !== null && record.actorAgentId === agentId;
    return isActor ? storableActorLabel(record.actorLabel) : null;
}
