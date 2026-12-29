import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { SubAgentScope, WorkflowNode } from '@ever-works/contracts';
import { AgentRepository } from '../database/repositories/agent.repository';
import type { OwnershipScope } from '../database/ownership-scope';
import type { Agent } from '../entities/agent.entity';
import {
    agentIdOfStep,
    problemOfStepAgent,
    refuseStepAgent,
    scopeOfStepAgent,
    type WorkflowStepAgentRefusal,
} from './workflow-step-agent';

/** Whose workflow it is and where it works. */
export interface WorkflowStepOwner {
    readonly userId: string;
    readonly workId: string | null;
    /** The Organization of the workflow. Absent: every Agent of the person. */
    readonly ownership?: OwnershipScope;
}

export type WorkflowStepAgent =
    | { readonly ok: true; readonly agentId: string; readonly scope: SubAgentScope }
    | ({ readonly ok: false } & WorkflowStepAgentRefusal);

/**
 * Finds the Agent that a step of a saved workflow gives its work to.
 *
 * A saved workflow has no Agent of its own, so nothing else can say with whose
 * rights a step works. The answer comes from the Agent's row, never from the step.
 */
@Injectable()
export class WorkflowStepAgentService {
    constructor(private readonly agents: AgentRepository) {}

    /** The Agent and what it may touch, for a step that is about to start. */
    async resolve(node: WorkflowNode, owner: WorkflowStepOwner): Promise<WorkflowStepAgent> {
        const agentId = agentIdOfStep(node);
        if (!agentId) return { ok: false, ...refuseStepAgent(node, 'agent-not-chosen') };

        const agent = await this.find(agentId, owner);
        if (!agent) return { ok: false, ...refuseStepAgent(node, 'agent-not-found') };

        const problem = problemOfStepAgent(agent, owner.workId);
        if (problem) return { ok: false, ...refuseStepAgent(node, problem) };
        return { ok: true, agentId: agent.id, scope: scopeOfStepAgent(agent, owner.workId) };
    }

    /**
     * What a person has to correct before the step can be saved. A paused Agent is
     * fine here: it can work again by the time the workflow runs.
     */
    async problemBeforeSaving(
        node: WorkflowNode,
        owner: WorkflowStepOwner,
    ): Promise<WorkflowStepAgentRefusal | null> {
        const answer = await this.resolve(node, owner);
        if (answer.ok === true) return null;
        if (answer.failureCode === 'agent-paused') return null;
        return { failureCode: answer.failureCode, error: answer.error };
    }

    private async find(agentId: string, owner: WorkflowStepOwner): Promise<Agent | null> {
        if (!isUUID(agentId)) return null;
        return this.agents.findByIdAndUser(agentId, owner.userId, owner.ownership);
    }
}
