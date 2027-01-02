import type { AgentStatus } from '@/lib/api/agents.shared';

const PAUSABLE: ReadonlySet<AgentStatus> = new Set(['active', 'running']);

const RESUMABLE: ReadonlySet<AgentStatus> = new Set(['draft', 'paused', 'error']);

/** A running Agent can be paused too: its run finishes and the Agent stays paused. */
export function canPauseAgent(status: AgentStatus): boolean {
    return PAUSABLE.has(status);
}

export function canResumeAgent(status: AgentStatus): boolean {
    return RESUMABLE.has(status);
}
