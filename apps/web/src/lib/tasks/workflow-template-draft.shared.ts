import type { TaskExtraRepo } from '@ever-works/contracts';
import {
    TASK_TEMPLATE_ABOUT_MAX_LENGTH,
    TASK_TEMPLATE_LABEL_MAX_LENGTH,
    TASK_TEMPLATE_NAME_MAX_LENGTH,
    TASK_TEMPLATE_STEP_PROMPT_MAX_LENGTH,
    TASK_TEMPLATE_STEP_TITLE_MAX_LENGTH,
    type TaskTemplateStepInput,
    type TaskTemplateStepRow,
} from '@/lib/api/task-templates.shared';

/** One step of a workflow while it is being written. */
export interface WorkflowStepDraft {
    /** Stays with the step when it moves, so `startsAfter` keeps meaning the same steps. */
    key: string;
    title: string;
    prompt: string;
    /** Empty for no Agent, the way `AgentSelect` takes it. */
    agentId: string;
    agentTemplateSlug: string | null;
    requiresApproval: boolean;
    /** Keys of the steps that have to be done before this one starts. */
    startsAfter: string[];
    workId: string | null;
    extraRepos: TaskExtraRepo[] | null;
}

export type StepMove = 'up' | 'down';

const KEY_PREFIX = 'step-';

function keyNumber(key: string): number {
    return Number(key.slice(KEY_PREFIX.length));
}

function nextKey(steps: WorkflowStepDraft[]): string {
    const highest = Math.max(0, ...steps.map((step) => keyNumber(step.key)));
    return `${KEY_PREFIX}${highest + 1}`;
}

function emptyStep(key: string, startsAfter: string[]): WorkflowStepDraft {
    return {
        key,
        title: '',
        prompt: '',
        agentId: '',
        agentTemplateSlug: null,
        requiresApproval: false,
        startsAfter,
        workId: null,
        extraRepos: null,
    };
}

export function firstWorkflowSteps(): WorkflowStepDraft[] {
    return [emptyStep(`${KEY_PREFIX}1`, [])];
}

export function workflowStepsOf(rows: TaskTemplateStepRow[]): WorkflowStepDraft[] {
    const ordered = [...rows].sort((a, b) => a.position - b.position);
    const keys = new Map(ordered.map((row, index) => [row.position, `${KEY_PREFIX}${index + 1}`]));
    return ordered.map((row) => ({
        key: keys.get(row.position) ?? '',
        title: row.title,
        prompt: row.prompt ?? '',
        agentId: row.agentId ?? '',
        agentTemplateSlug: row.agentTemplateSlug,
        requiresApproval: row.requiresApproval,
        startsAfter: (row.dependsOn ?? []).flatMap((position) => keys.get(position) ?? []),
        workId: row.workId,
        extraRepos: row.extraRepos,
    }));
}

/** A new step comes last and starts after the one before it, as in a plain list of steps. */
export function addStep(steps: WorkflowStepDraft[]): WorkflowStepDraft[] {
    const last = steps[steps.length - 1];
    const startsAfter = last ? [last.key] : [];
    return [...steps, emptyStep(nextKey(steps), startsAfter)];
}

export function duplicateStep(steps: WorkflowStepDraft[], key: string): WorkflowStepDraft[] {
    const index = steps.findIndex((step) => step.key === key);
    if (index === -1) return steps;
    const copy = { ...steps[index], key: nextKey(steps) };
    return [...steps.slice(0, index + 1), copy, ...steps.slice(index + 1)];
}

/** What waited for the removed step now waits for what that step waited for. */
export function removeStep(steps: WorkflowStepDraft[], key: string): WorkflowStepDraft[] {
    const removed = steps.find((step) => step.key === key);
    if (!removed) return steps;
    return steps
        .filter((step) => step.key !== key)
        .map((step) => {
            if (!step.startsAfter.includes(key)) return step;
            const others = step.startsAfter.filter((other) => other !== key);
            const startsAfter = [...new Set([...others, ...removed.startsAfter])];
            return { ...step, startsAfter };
        });
}

function withKeysExchanged(keys: string[], one: string, other: string): string[] {
    return keys.map((key) => {
        if (key === one) return other;
        if (key === other) return one;
        return key;
    });
}

function neighbourOf(index: number, move: StepMove): number {
    if (move === 'up') return index - 1;
    return index + 1;
}

/**
 * Moves a step past its neighbour. When the later of the two starts after the earlier one they
 * also change places in the order of work: A, B, C moved to A, C, B then runs in that order.
 * Two steps that don't depend on each other only change places in the list.
 */
export function moveStep(
    steps: WorkflowStepDraft[],
    key: string,
    move: StepMove,
): WorkflowStepDraft[] {
    const index = steps.findIndex((step) => step.key === key);
    const neighbour = neighbourOf(index, move);
    const isAtTheEnd = neighbour < 0 || neighbour >= steps.length;
    if (index === -1 || isAtTheEnd) return steps;

    const earlier = steps[Math.min(index, neighbour)];
    const later = steps[Math.max(index, neighbour)];
    const reordered = [...steps];
    reordered[Math.min(index, neighbour)] = later;
    reordered[Math.max(index, neighbour)] = earlier;
    if (!later.startsAfter.includes(earlier.key)) return reordered;

    return reordered.map((step) => {
        let place = step;
        if (step === later) place = earlier;
        if (step === earlier) place = later;
        const startsAfter = withKeysExchanged(place.startsAfter, earlier.key, later.key);
        return { ...step, startsAfter };
    });
}

/** Every step that waits for this one, directly or through others. */
function stepsWaitingFor(steps: WorkflowStepDraft[], key: string): Set<string> {
    const waiting = new Set<string>();
    const open = [key];
    while (open.length > 0) {
        const current = open.pop();
        for (const step of steps) {
            const isNew = !waiting.has(step.key);
            if (isNew && current !== undefined && step.startsAfter.includes(current)) {
                waiting.add(step.key);
                open.push(step.key);
            }
        }
    }
    return waiting;
}

export interface NumberedStep {
    step: WorkflowStepDraft;
    number: number;
}

/**
 * The steps this one may start after: the earlier ones, and what is chosen already. A step that
 * waits for this one is left out, so the choice can never become a circle.
 */
export function stepsToStartAfter(steps: WorkflowStepDraft[], key: string): NumberedStep[] {
    const index = steps.findIndex((step) => step.key === key);
    if (index === -1) return [];
    const chosen = steps[index].startsAfter;
    const waiting = stepsWaitingFor(steps, key);
    return steps
        .map((step, position) => ({ step, number: position + 1 }))
        .filter(({ step, number }) => {
            if (step.key === key) return false;
            if (chosen.includes(step.key)) return true;
            const isEarlier = number - 1 < index;
            return isEarlier && !waiting.has(step.key);
        });
}

function textOrNull(text: string): string | null {
    if (text === '') return null;
    return text;
}

export function workflowStepInputs(steps: WorkflowStepDraft[]): TaskTemplateStepInput[] {
    const positions = new Map(steps.map((step, position) => [step.key, position]));
    return steps.map((step) => ({
        title: step.title.trim(),
        prompt: textOrNull(step.prompt.trim()),
        agentId: textOrNull(step.agentId),
        agentTemplateSlug: step.agentTemplateSlug,
        requiresApproval: step.requiresApproval,
        dependsOn: step.startsAfter
            .flatMap((key) => positions.get(key) ?? [])
            .sort((a, b) => a - b),
        workId: step.workId,
        extraRepos: step.extraRepos,
    }));
}

export function workflowDescription(text: string): string | null {
    return textOrNull(text.trim());
}

export function workflowLabels(text: string): string[] {
    const labels = text
        .split(',')
        .map((label) => label.trim())
        .filter((label) => label !== '');
    return [...new Set(labels)];
}

const SLUG_MAX_LENGTH = 70;
const SLUG_WITHOUT_LATIN_LETTERS = 'workflow';

/** The slug of the name, with a number when another template has it already. */
export function freeWorkflowSlug(name: string, taken: string[]): string {
    const words = name.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const shortened = words.join('-').slice(0, SLUG_MAX_LENGTH).replace(/-$/, '');
    const base = shortened || SLUG_WITHOUT_LATIN_LETTERS;
    const used = new Set(taken);
    let slug = base;
    let number = 2;
    while (used.has(slug)) {
        slug = `${base}-${number}`;
        number += 1;
    }
    return slug;
}

export type FieldProblem = { kind: 'missing' } | { kind: 'tooLong'; count: number; max: number };

/** An empty field is not wrong before the first try to save. */
export function problemAfterTry(
    hasTried: boolean,
    problem: FieldProblem | null,
): FieldProblem | null {
    if (!hasTried) return null;
    return problem;
}

function requiredText(text: string, max: number): FieldProblem | null {
    if (text.trim() === '') return { kind: 'missing' };
    return optionalText(text, max);
}

function optionalText(text: string, max: number): FieldProblem | null {
    const count = text.trim().length;
    if (count > max) return { kind: 'tooLong', count, max };
    return null;
}

export function workflowNameProblem(name: string): FieldProblem | null {
    return requiredText(name, TASK_TEMPLATE_NAME_MAX_LENGTH);
}

export function workflowDescriptionProblem(description: string): FieldProblem | null {
    return optionalText(description, TASK_TEMPLATE_ABOUT_MAX_LENGTH);
}

export function hasTooLongLabel(labelsText: string): boolean {
    return workflowLabels(labelsText).some(
        (label) => label.length > TASK_TEMPLATE_LABEL_MAX_LENGTH,
    );
}

export function stepTitleProblem(step: WorkflowStepDraft): FieldProblem | null {
    return requiredText(step.title, TASK_TEMPLATE_STEP_TITLE_MAX_LENGTH);
}

export function stepPromptProblem(step: WorkflowStepDraft): FieldProblem | null {
    return optionalText(step.prompt, TASK_TEMPLATE_STEP_PROMPT_MAX_LENGTH);
}
