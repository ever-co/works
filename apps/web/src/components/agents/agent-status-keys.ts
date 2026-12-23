import type { AgentStatus } from '@/lib/api/agents.shared';

/** The text for each status of an Agent, under `dashboard.agentsPage.card`. */
export const AGENT_STATUS_KEYS = {
    draft: 'statusDraft',
    active: 'statusActive',
    paused: 'statusPaused',
    running: 'statusRunning',
    error: 'statusError',
    archived: 'statusArchived',
} as const satisfies Record<AgentStatus, string>;
