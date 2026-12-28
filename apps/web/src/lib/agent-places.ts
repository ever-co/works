import type { AgentScope } from '@/lib/api/agents';

/** A scope that needs one Mission, Idea or Work to go with it. */
export type AgentPlaceScope = Exclude<AgentScope, 'tenant'>;

export interface AgentPlace {
    id: string;
    label: string;
}
