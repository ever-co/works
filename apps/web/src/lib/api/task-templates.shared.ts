/**
 * Tasks upgrades — workflow Task Template types shared with `'use client'`
 * components (no `server-only` imports here; the fetchers live in
 * `task-templates.ts`).
 */

import type { TaskExtraRepo } from '@ever-works/contracts';
import type { AgentPickerOption } from './agents.shared';

export interface TaskTemplateStepRow {
    id: string;
    templateId: string;
    position: number;
    title: string;
    prompt: string | null;
    agentId: string | null;
    agentTemplateSlug: string | null;
    requiresApproval: boolean;
    dependsOn: number[] | null;
    /**
     * Multi-repo decomposition (slice AH): the Work THIS step files its
     * sub-task against, and the extra repositories that sub-task mounts.
     * `null` on both = inherit the tree's Work, mount nothing extra.
     */
    workId: string | null;
    extraRepos: TaskExtraRepo[] | null;
    createdAt: string;
}

export interface TaskTemplateRow {
    id: string;
    userId: string;
    name: string;
    slug: string;
    description: string | null;
    labels: string[] | null;
    steps: TaskTemplateStepRow[];
    createdAt: string;
    updatedAt: string;
}

/**
 * Longest description `POST /task-templates/:id/instantiate` takes
 * (`InstantiateTaskTemplateDto.description`, `@MaxLength(8000)`). A blank
 * Task's description has no such cap, so the New-Task form checks it only in
 * template mode.
 */
export const TASK_TEMPLATE_DESCRIPTION_MAX_LENGTH = 8000;

/** Limits of `CreateTaskTemplateDto` and `TaskTemplateStepDto`. */
export const TASK_TEMPLATE_MAX_STEPS = 30;
export const TASK_TEMPLATE_NAME_MAX_LENGTH = 200;
export const TASK_TEMPLATE_ABOUT_MAX_LENGTH = 4000;
export const TASK_TEMPLATE_LABEL_MAX_LENGTH = 80;
export const TASK_TEMPLATE_STEP_TITLE_MAX_LENGTH = 200;
export const TASK_TEMPLATE_STEP_PROMPT_MAX_LENGTH = 8000;

export interface TaskTemplateStepInput {
    title: string;
    prompt: string | null;
    agentId: string | null;
    agentTemplateSlug: string | null;
    requiresApproval: boolean;
    /** 0-based positions of the steps this one waits for. */
    dependsOn: number[];
    workId: string | null;
    extraRepos: TaskExtraRepo[] | null;
}

/** The API replaces the whole list of steps, so every step carries all of its fields. */
export interface SaveTaskTemplateInput {
    name: string;
    description: string | null;
    /** Left out when they did not change. */
    labels?: string[];
    steps: TaskTemplateStepInput[];
}

export type TaskTemplateStepRefusal = 'agent' | 'work' | 'repositories';

export type SaveTaskTemplateResult =
    | { success: true; template: TaskTemplateRow }
    /** `step` is the 0-based position of the step that has to change. */
    | { success: false; reason: TaskTemplateStepRefusal; step: number };

export interface InstantiateTemplateInput {
    title: string;
    description?: string | null;
    workId?: string | null;
    missionId?: string | null;
    ideaId?: string | null;
    branchName?: string | null;
    /** Who does which step, by step position. `null` leaves the step open. */
    agents?: Record<string, string | null>;
}

/** Nothing was made: the Agent chosen for the step at this 0-based position can't be used. */
export interface RefusedStepAgent {
    refusedStep: number;
}

/** Where a workflow is going to start. */
export interface TaskTemplatePlace {
    workId?: string | null;
    missionId?: string | null;
    ideaId?: string | null;
}

export interface TaskTemplateStepAgent {
    position: number;
    /** Who does the step when the workflow starts now. */
    agent: Pick<AgentPickerOption, 'id' | 'name' | 'status'> | null;
    /** The ready-made Agent the step is written for, when the platform brings it along. */
    readyMade: { slug: string; name: string } | null;
}

export interface TaskTemplateStepAgents {
    templateId: string;
    steps: TaskTemplateStepAgent[];
}

export type ReadStepAgentsResult =
    | { success: true; templates: TaskTemplateStepAgents[]; agents: AgentPickerOption[] }
    | { success: false };
