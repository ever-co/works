import type { AgentPickerOption } from '@/lib/api/agents.shared';
import type { TaskTemplateStepAgent } from '@/lib/api/task-templates.shared';

/** What the person changed, by step position. An empty id leaves the step open. */
export type StepAgentChoices = Readonly<Record<number, string>>;

/** The body field of the start: only what the person changed, the API finds the rest itself. */
export function chosenStepAgents(
    choices: StepAgentChoices,
): Record<string, string | null> | undefined {
    const entries = Object.entries(choices);
    if (entries.length === 0) return undefined;
    return Object.fromEntries(entries.map(([position, agentId]) => [position, agentId || null]));
}

/** Choosing what the step gets anyway is no change. */
export function withChoice(
    choices: StepAgentChoices,
    shown: TaskTemplateStepAgent,
    agentId: string,
): StepAgentChoices {
    const changed: Record<number, string> = { ...choices, [shown.position]: agentId };
    const isDefault = agentId === (shown.agent?.id ?? '');
    if (isDefault) delete changed[shown.position];
    return changed;
}

/** The list a picker shows ends at a page, and the Agent of a step may be beyond it. */
export function withStepAgents(
    agents: readonly AgentPickerOption[],
    steps: readonly TaskTemplateStepAgent[],
): AgentPickerOption[] {
    const known = new Map(agents.map((agent) => [agent.id, agent]));
    for (const { agent } of steps) {
        if (agent && !known.has(agent.id)) known.set(agent.id, { ...agent, slug: agent.id });
    }
    return [...known.values()];
}
