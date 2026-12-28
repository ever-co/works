import type { AgentStatusDto, AgentStatusReasonCode } from '@ever-works/contracts';
import { oneLine } from '../../utils/plain-text';
import { fleetRequest } from '../fleet/fleet-client';
import type { Agent } from './agents';

/** The platform reads the state of at most this many Agents at once. */
const BATCH_SIZE = 100;

const WORDS: Record<AgentStatusReasonCode, string> = {
    working: 'working',
    idle: 'idle',
    waitingOnYou: 'waits for you',
    pausedByYou: 'paused',
    blockedOnCredential: 'needs a connection',
    stoppedByFailures: 'stopped after failures',
    stoppedAtACap: 'stopped at its budget',
    stoppedByThePlatform: 'stopped by the platform',
    blockedOnSchedule: 'its schedule cannot run',
    notStarted: 'not started',
    archived: 'archived',
};

/** What each Agent does right now and why it does not work, by its id. */
export async function loadStates(agents: Agent[]): Promise<Map<string, AgentStatusDto>> {
    const states = new Map<string, AgentStatusDto>();
    for (let start = 0; start < agents.length; start += BATCH_SIZE) {
        const batch = agents.slice(start, start + BATCH_SIZE);
        const { statuses } = await fleetRequest<{ statuses: AgentStatusDto[] }>({
            method: 'GET',
            path: '/agents/status',
            query: { ids: batch.map((agent) => agent.id).join(',') },
        });
        statuses.forEach((state) => states.set(state.agentId, state));
    }
    return states;
}

/** `paused: wrong branch`, `stopped after failures (3)`, or the bare status of the Agent. */
export function describeAgentState(agent: Agent, state: AgentStatusDto | undefined): string {
    if (!state) {
        return agent.status;
    }
    let words = WORDS[state.reason] ?? state.reason;
    if (state.failureCount) {
        words = `${words} (${state.failureCount})`;
    }
    const why = state.note ?? state.subjectLabel ?? state.activity;
    if (!why) {
        return words;
    }
    return `${words}: ${oneLine(why, 60)}`;
}
