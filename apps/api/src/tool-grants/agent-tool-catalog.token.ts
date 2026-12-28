import type { AgentToolCatalogEntry } from '@ever-works/contracts';

/**
 * The static list of agent tools, injected so the controller does not load the
 * whole agents barrel for one pure function.
 */
export const AGENT_TOOL_CATALOG = Symbol('AGENT_TOOL_CATALOG');

export type AgentToolCatalogReader = () => AgentToolCatalogEntry[];
