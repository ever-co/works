import type { WorkflowGraph, WorkflowNode } from '@ever-works/contracts';

/** The kind of step that gives work to an Agent. */
const AGENT_STEP_KIND = 'agent.delegate';

/** One step that gives work to an Agent. `agentId` is empty while none is chosen. */
export interface WorkflowAgentStep {
    readonly id: string;
    readonly name: string;
    readonly agentId: string;
}

/** The Agent for each step, by the id of the step. */
export type StepAgentChoices = Readonly<Record<string, string>>;

/** What the API answers when a step has no Agent it can use, and the text for it. */
const PROBLEM_TEXTS = {
    'agent-not-chosen': 'notChosen',
    'agent-not-found': 'notFound',
    'agent-paused': 'paused',
    'agent-archived': 'archived',
    'agent-other-work': 'otherWork',
} as const;

export type StepAgentProblemText = (typeof PROBLEM_TEXTS)[keyof typeof PROBLEM_TEXTS];

function isProblemCode(code: string): code is keyof typeof PROBLEM_TEXTS {
    return Object.hasOwn(PROBLEM_TEXTS, code);
}

/** The key of the text for a failure code, or null for every other failure. */
export function stepAgentProblemText(code: string | null | undefined): StepAgentProblemText | null {
    if (!code || !isProblemCode(code)) return null;
    return PROBLEM_TEXTS[code];
}

export function workflowStepName(node: WorkflowNode): string {
    return node.name?.trim() || node.id;
}

export function agentStepsOf(graph: WorkflowGraph | null | undefined): WorkflowAgentStep[] {
    const nodes = graph?.nodes ?? [];
    return nodes.filter((node) => node.kind === AGENT_STEP_KIND).map(toAgentStep);
}

function toAgentStep(node: WorkflowNode): WorkflowAgentStep {
    const agentId = node.config?.agentId;
    return {
        id: node.id,
        name: workflowStepName(node),
        agentId: typeof agentId === 'string' ? agentId : '',
    };
}

/** The same graph with the chosen Agents. Steps of another kind are never touched. */
export function withStepAgents(graph: WorkflowGraph, choices: StepAgentChoices): WorkflowGraph {
    const nodes = graph.nodes.map((node) => {
        const agentId = choices[node.id];
        if (node.kind !== AGENT_STEP_KIND || !agentId) return node;
        return { ...node, config: { ...node.config, agentId } };
    });
    return { ...graph, nodes };
}
