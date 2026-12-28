import { describe, expect, it } from 'vitest';
import type { TaskTemplateStepRow } from '@/lib/api/task-templates.shared';
import {
    addStep,
    duplicateStep,
    firstWorkflowSteps,
    freeWorkflowSlug,
    moveStep,
    removeStep,
    stepsToStartAfter,
    workflowLabels,
    workflowStepInputs,
    workflowStepsOf,
    type WorkflowStepDraft,
} from './workflow-template-draft.shared';

function row(position: number, title: string, dependsOn: number[] | null): TaskTemplateStepRow {
    return {
        id: `row-${position}`,
        templateId: 'template-1',
        position,
        title,
        prompt: null,
        agentId: null,
        agentTemplateSlug: null,
        requiresApproval: false,
        dependsOn,
        workId: null,
        extraRepos: null,
        createdAt: '2026-01-01T00:00:00.000Z',
    };
}

/** "A" before "B" before "C" before "D". */
function chain(): WorkflowStepDraft[] {
    return workflowStepsOf([
        row(0, 'A', null),
        row(1, 'B', [0]),
        row(2, 'C', [1]),
        row(3, 'D', [2]),
    ]);
}

function order(steps: WorkflowStepDraft[]): string[] {
    return workflowStepInputs(steps).map((step) => `${step.title}:${step.dependsOn.join('+')}`);
}

function keyOf(steps: WorkflowStepDraft[], title: string): string {
    return steps.find((step) => step.title === title)?.key ?? '';
}

describe('the steps of a workflow while it is written', () => {
    it('gives back what the form does not show exactly as it came', () => {
        const extraRepos = [{ connectionId: 'connection-1' }] as TaskTemplateStepRow['extraRepos'];
        const stored = {
            ...row(0, 'A', null),
            agentTemplateSlug: 'starter-planner',
            workId: 'work-2',
            extraRepos,
        };

        expect(workflowStepInputs(workflowStepsOf([stored]))[0]).toMatchObject({
            agentTemplateSlug: 'starter-planner',
            workId: 'work-2',
            extraRepos,
        });
    });

    it('starts a new step after the last one', () => {
        const steps = addStep(addStep(firstWorkflowSteps()));

        expect(workflowStepInputs(steps).map((step) => step.dependsOn)).toEqual([[], [0], [1]]);
    });

    it('changes the order of work when a step moves past the one it waits for', () => {
        const steps = chain();

        expect(order(moveStep(steps, keyOf(steps, 'C'), 'up'))).toEqual([
            'A:',
            'C:0',
            'B:1',
            'D:2',
        ]);
        expect(order(moveStep(steps, keyOf(steps, 'B'), 'down'))).toEqual([
            'A:',
            'C:0',
            'B:1',
            'D:2',
        ]);
    });

    it('keeps what a step waits for when it moves past an independent one', () => {
        const steps = workflowStepsOf([row(0, 'A', null), row(1, 'B', [0]), row(2, 'C', [0])]);

        expect(order(moveStep(steps, keyOf(steps, 'C'), 'up'))).toEqual(['A:', 'C:0', 'B:0']);
    });

    it('closes the gap a removed step leaves', () => {
        const steps = chain();

        expect(order(removeStep(steps, keyOf(steps, 'B')))).toEqual(['A:', 'C:0', 'D:1']);
    });

    it('puts a copy behind its step', () => {
        const steps = chain();

        expect(order(duplicateStep(steps, keyOf(steps, 'B')))).toEqual([
            'A:',
            'B:0',
            'B:0',
            'C:1',
            'D:3',
        ]);
    });

    it('never offers a step that would close a circle', () => {
        const steps = workflowStepsOf([row(0, 'A', [2]), row(1, 'B', [0]), row(2, 'C', null)]);
        const titlesFor = (title: string) =>
            stepsToStartAfter(steps, keyOf(steps, title)).map(({ step }) => step.title);

        expect(titlesFor('A')).toEqual(['C']);
        expect(titlesFor('B')).toEqual(['A']);
        expect(titlesFor('C')).toEqual([]);
    });
});

describe('freeWorkflowSlug', () => {
    it('counts on when the name is taken and has a word for a name in another alphabet', () => {
        expect(freeWorkflowSlug('Product release!', [])).toBe('product-release');
        expect(freeWorkflowSlug('Product release', ['product-release'])).toBe('product-release-2');
        expect(freeWorkflowSlug('Випуск продукту', ['workflow'])).toBe('workflow-2');
    });
});

describe('workflowLabels', () => {
    it('reads each label once', () => {
        expect(workflowLabels(' release, web ,, release')).toEqual(['release', 'web']);
    });
});
