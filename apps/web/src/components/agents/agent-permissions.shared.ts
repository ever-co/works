import type { AgentPermissions } from '@/lib/api/agents';

/**
 * The Agent's permission switches in the order the Settings and Capabilities
 * tabs show them. Each one is also its key under
 * `dashboard.agentsPage.permissions`.
 */
export const AGENT_PERMISSION_KEYS = [
    'canCreateAgents',
    'canAssignTasks',
    'canEditSkills',
    'canEditAgentFiles',
    'canSpend',
    'canCommitToRepo',
    'canOpenPullRequests',
    'canCallExternalTools',
] as const satisfies ReadonlyArray<keyof AgentPermissions>;
