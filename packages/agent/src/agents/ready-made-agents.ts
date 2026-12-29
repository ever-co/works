import { AGENT_TEMPLATES, type AgentTemplate } from './agent-templates';
import { WORKFLOW_AGENT_TEMPLATES } from './workflow-agent-templates';

const READY_MADE_AGENTS: readonly AgentTemplate[] = [
    ...AGENT_TEMPLATES,
    ...WORKFLOW_AGENT_TEMPLATES,
];

/** Every Agent a person can make with one click: the go-to-market ones first. */
export function listReadyMadeAgents(): readonly AgentTemplate[] {
    return READY_MADE_AGENTS;
}

/** `undefined` when the platform brings no such Agent along. */
export function getReadyMadeAgent(slug: string): AgentTemplate | undefined {
    return READY_MADE_AGENTS.find((template) => template.slug === slug);
}
