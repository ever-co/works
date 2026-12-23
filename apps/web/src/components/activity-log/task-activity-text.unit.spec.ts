import { describe, expect, it } from 'vitest';
import { taskActivityPhrase, taskIdOf, taskTitleOf } from './task-activity-text';

const TASK_ID = 'f895f243-8c1d-4b7e-9a51-2d0c6e4b7a10';

function taskRow(actionType: string, details: Record<string, unknown> = {}) {
    return {
        actionType,
        details: { ...details, resourceType: 'task', resourceId: TASK_ID },
    };
}

describe('Task activity rows', () => {
    it('reads the Task of a row the Task writers stamped', () => {
        expect(taskIdOf(taskRow('task_created'))).toBe(TASK_ID);
        expect(
            taskIdOf({
                actionType: 'task_created',
                details: { resourceType: 'agent', resourceId: 'a1' },
            }),
        ).toBeNull();
        expect(taskIdOf({ actionType: 'task_created', details: null })).toBeNull();
    });

    it('says nothing about a row that is not a Task row, so it keeps its stored summary', () => {
        expect(taskActivityPhrase({ actionType: 'task_created', details: {} })).toBeNull();
        expect(
            taskActivityPhrase({ actionType: 'schedule_executed', details: { source: 'run-now' } }),
        ).toBeNull();
    });

    it('names the kinds that need no detail', () => {
        expect(
            taskActivityPhrase(taskRow('task_created', { slug: 'fix-login', title: 'Fix login' })),
        ).toEqual({ key: 'created' });
        expect(taskActivityPhrase(taskRow('task_deleted', { slug: 'fix-login' }))).toEqual({
            key: 'deleted',
        });
        expect(
            taskActivityPhrase(
                taskRow('task_assignee_added', { assigneeType: 'agent', assigneeId: 'a1' }),
            ),
        ).toEqual({ key: 'assigneeAdded' });
        expect(taskActivityPhrase(taskRow('task_assignee_removed'))).toEqual({
            key: 'assigneeRemoved',
        });
        expect(
            taskActivityPhrase(taskRow('task_blocker_added', { blockedByTaskId: 't2' })),
        ).toEqual({ key: 'blockerAdded' });
        expect(
            taskActivityPhrase(taskRow('task_blocker_removed', { blockedByTaskId: 't2' })),
        ).toEqual({ key: 'blockerRemoved' });
        expect(
            taskActivityPhrase(taskRow('task_commented', { messageId: 'm1', mentions: [] })),
        ).toEqual({ key: 'commented' });
    });

    it('lists the changed fields of an update in the order the API compares them', () => {
        const row = taskRow('task_updated', {
            priority: { before: 'low', after: 'high' },
            title: { before: 'Fix login', after: 'Fix the login page' },
        });

        expect(taskActivityPhrase(row)).toEqual({ key: 'changed', fields: ['title', 'priority'] });
    });

    it('leaves out a field the API stored with the same value before and after', () => {
        const row = taskRow('task_updated', {
            description: { before: 'Old steps', after: 'New steps' },
            labels: { before: ['web'], after: ['web'] },
        });
        expect(taskActivityPhrase(row)).toEqual({ key: 'changed', fields: ['description'] });
        const labelsOnly = taskRow('task_updated', {
            labels: { before: ['web', 'auth'], after: ['web', 'auth'] },
        });
        expect(taskActivityPhrase(labelsOnly)).toEqual({ key: 'edited' });
    });

    it('says only that the Task was edited when no field or an unknown field changed', () => {
        expect(taskActivityPhrase(taskRow('task_updated'))).toEqual({ key: 'edited' });
        const row = taskRow('task_updated', {
            priority: { before: 'low', after: 'high' },
            colour: { before: 'red', after: 'blue' },
        });
        expect(taskActivityPhrase(row)).toEqual({ key: 'edited' });
    });

    it('tells a scheduled run from a removed one', () => {
        const scheduled = taskRow('task_updated', { scheduledAt: '2026-12-24T09:00:00.000Z' });
        expect(taskActivityPhrase(scheduled)).toEqual({
            key: 'scheduled',
            time: '2026-12-24T09:00:00.000Z',
        });
        expect(taskActivityPhrase(taskRow('task_updated', { scheduledAt: null }))).toEqual({
            key: 'unscheduled',
        });
    });

    it('reads a move between statuses, and a run started with an Agent', () => {
        const moved = taskRow('task_transitioned', {
            from: 'todo',
            to: 'in_progress',
            force: false,
        });
        expect(taskActivityPhrase(moved)).toEqual({
            key: 'moved',
            from: 'todo',
            to: 'in_progress',
        });
        expect(taskActivityPhrase(taskRow('task_transitioned', { force: true }))).toBeNull();
    });

    it('says what the job runtime did with a run: started, waiting or refused', () => {
        const run = (dispatched: boolean, parked: boolean, runId: string | null) =>
            taskRow('task_transitioned', {
                action: 'run',
                agentId: 'a1',
                runId,
                dispatched,
                parked,
            });

        expect(taskActivityPhrase(run(true, false, 'r1'))).toEqual({ key: 'runStarted' });
        expect(taskActivityPhrase(run(false, true, 'r1'))).toEqual({ key: 'runWaiting' });
        expect(taskActivityPhrase(run(false, false, null))).toEqual({ key: 'runNotStarted' });
        const unknownOutcome = taskRow('task_transitioned', {
            action: 'run',
            agentId: 'a1',
            runId: 'r1',
        });
        expect(taskActivityPhrase(unknownOutcome)).toBeNull();
    });

    it('reads an occurrence a person started with Run now', () => {
        const row = taskRow('schedule_executed', {
            source: 'run-now',
            instanceId: 'i1',
            runIds: [],
        });
        expect(taskActivityPhrase(row)).toEqual({ key: 'instanceCreated' });
        expect(taskActivityPhrase(taskRow('schedule_executed', { source: 'cron' }))).toBeNull();
    });

    it('keeps the stored summary for a Task kind it does not know', () => {
        expect(taskActivityPhrase(taskRow('task_merged', { prNumber: 12 }))).toBeNull();
    });

    it('finds the title a created row or a title change stores', () => {
        expect(
            taskTitleOf(taskRow('task_created', { slug: 'fix-login', title: 'Fix login' })),
        ).toBe('Fix login');
        const renamed = taskRow('task_updated', {
            title: { before: 'Fix login', after: 'Fix the login page' },
        });
        expect(taskTitleOf(renamed)).toBe('Fix the login page');
        expect(taskTitleOf(taskRow('task_deleted', { slug: 'fix-login' }))).toBeNull();
        expect(taskTitleOf(taskRow('task_created', { title: '  ' }))).toBeNull();
    });
});
