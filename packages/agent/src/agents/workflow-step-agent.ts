import type { SubAgentScope, WorkflowNode } from '@ever-works/contracts';
import { AgentStatus } from '../entities/agent.entity';
import type { Agent } from '../entities/agent.entity';

/** The kind of step that gives work to an Agent. */
export const WORKFLOW_AGENT_STEP_KIND = 'agent.delegate';

/**
 * Why a step cannot give its work to an Agent. Saved as the failure code of the
 * run, so a code may be added but never renamed.
 */
export type WorkflowStepAgentProblem =
    'agent-not-chosen' | 'agent-not-found' | 'agent-paused' | 'agent-archived' | 'agent-other-work';

export interface WorkflowStepAgentRefusal {
    readonly failureCode: WorkflowStepAgentProblem;
    readonly error: string;
}

const SENTENCES: Record<WorkflowStepAgentProblem, (step: string) => string> = {
    'agent-not-chosen': (step) => `Step “${step}” gives work to an Agent. Choose which one.`,
    'agent-not-found': (step) => `The Agent of step “${step}” is not there any more.`,
    'agent-paused': (step) =>
        `The Agent of step “${step}” is paused. Let it work again, then run the workflow.`,
    'agent-archived': (step) => `The Agent of step “${step}” is archived. Choose another one.`,
    'agent-other-work': (step) =>
        `The Agent of step “${step}” belongs to another Work. Choose another one.`,
};

export function isAgentStep(node: WorkflowNode): boolean {
    return node.kind === WORKFLOW_AGENT_STEP_KIND;
}

/** The Agent the author of the workflow chose for this step. */
export function agentIdOfStep(node: WorkflowNode): string | null {
    const agentId = node.config?.['agentId'];
    if (typeof agentId !== 'string') return null;
    const trimmed = agentId.trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function refuseStepAgent(
    node: WorkflowNode,
    problem: WorkflowStepAgentProblem,
): WorkflowStepAgentRefusal {
    const step = node.name?.trim() || node.id;
    return { failureCode: problem, error: SENTENCES[problem](step) };
}

/** What keeps an existing Agent from working for a workflow, if anything does. */
export function problemOfStepAgent(
    agent: Pick<Agent, 'status' | 'workId'>,
    workId: string | null,
): WorkflowStepAgentProblem | null {
    const bothNameAWork = Boolean(agent.workId) && Boolean(workId);
    if (bothNameAWork && agent.workId !== workId) return 'agent-other-work';
    if (agent.status === AgentStatus.ARCHIVED) return 'agent-archived';
    if (agent.status === AgentStatus.PAUSED) return 'agent-paused';
    return null;
}

/**
 * What the Agent of a step holds. The step can only take away from it.
 *
 * The wildcard says "every tool of this Agent": the run of the Agent resolves its
 * own list and its own permissions, so nothing is added to them here.
 */
export function scopeOfStepAgent(
    agent: Pick<Agent, 'workId' | 'organizationId' | 'permissions'>,
    workId: string | null,
): SubAgentScope {
    return {
        allowedTools: ['*'],
        workId: agent.workId ?? workId,
        organizationId: agent.organizationId ?? null,
        networkAccess: Boolean(agent.permissions?.canCallExternalTools),
    };
}
