import { getReadyMadeAgent } from '../agents/ready-made-agents';
import { AgentScope, AgentStatus, type Agent } from '../entities/agent.entity';
import type { TaskTemplateStep } from '../entities/task-template-step.entity';

/** Where the Tasks of a workflow are filed. A step may name a Work of its own. */
export interface TaskTemplatePlace {
    workId?: string | null;
    missionId?: string | null;
    ideaId?: string | null;
}

/** Who a person put on the steps by hand, by step position. `null` leaves the step open. */
export type TaskTemplateAgentChoices = Record<string, string | null>;

export type TaskTemplateAgent = Pick<Agent, 'id' | 'name' | 'status'>;

export interface TaskTemplateStepAgent {
    position: number;
    /** Who does the step when the workflow starts now, or `null` for nobody yet. */
    agent: TaskTemplateAgent | null;
    /** The ready-made Agent the step is written for, when the platform brings it along. */
    readyMade: { slug: string; name: string } | null;
}

export interface TaskTemplateStepAgents {
    templateId: string;
    steps: TaskTemplateStepAgent[];
}

type StepOfTemplate = Pick<TaskTemplateStep, 'position'> &
    Partial<Pick<TaskTemplateStep, 'agentId' | 'agentTemplateSlug' | 'workId'>>;

/** Steps that name no Agent and say for which ready-made one they are written. */
export function templateSlugsOf(steps: readonly StepOfTemplate[]): string[] {
    const slugs = new Set<string>();
    for (const step of steps) {
        if (step.agentId || !step.agentTemplateSlug) continue;
        slugs.add(step.agentTemplateSlug);
    }
    return [...slugs];
}

function isInPlace(agent: Agent, place: TaskTemplatePlace): boolean {
    switch (agent.scope) {
        case AgentScope.WORK:
            return Boolean(place.workId) && agent.workId === place.workId;
        case AgentScope.MISSION:
            return Boolean(place.missionId) && agent.missionId === place.missionId;
        case AgentScope.IDEA:
            return Boolean(place.ideaId) && agent.ideaId === place.ideaId;
        default:
            return false;
    }
}

/** Lower comes first; `null` means the Agent belongs somewhere else. */
function rankOf(agent: Agent, place: TaskTemplatePlace): number | null {
    const isHere = isInPlace(agent, place);
    const isForEverything = agent.scope === AgentScope.TENANT;
    if (!isHere && !isForEverything) return null;
    const placeRank = isHere ? 0 : 1;
    const isPaused = agent.status === AgentStatus.PAUSED;
    // A paused Agent would leave the step waiting, so any other one goes before it.
    return isPaused ? placeRank + 2 : placeRank;
}

/**
 * The person's Agent for a step that names none: made from the step's ready-made Agent, first in
 * the step's own Work (Mission, Idea), then for everything. `agents` comes oldest first.
 */
export function suitedAgentOf(
    step: StepOfTemplate,
    agents: readonly Agent[],
    place: TaskTemplatePlace,
): Agent | null {
    if (step.agentId || !step.agentTemplateSlug) return null;
    const stepPlace = { ...place, workId: step.workId ?? place.workId };
    let best: Agent | null = null;
    let bestRank = Number.POSITIVE_INFINITY;
    for (const agent of agents) {
        if (agent.templateSlug !== step.agentTemplateSlug) continue;
        const rank = rankOf(agent, stepPlace);
        if (rank === null || rank >= bestRank) continue;
        best = agent;
        bestRank = rank;
    }
    return best;
}

export function readyMadeOf(step: StepOfTemplate): TaskTemplateStepAgent['readyMade'] {
    if (!step.agentTemplateSlug) return null;
    const template = getReadyMadeAgent(step.agentTemplateSlug);
    if (!template) return null;
    return { slug: template.slug, name: template.name };
}

export function toTemplateAgent(agent: TaskTemplateAgent): TaskTemplateAgent {
    return { id: agent.id, name: agent.name, status: agent.status };
}
