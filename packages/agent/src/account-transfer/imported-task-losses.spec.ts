import { importedTaskWarning, taskPartsLeftBehind } from './imported-task-losses';
import type { ExportedTask } from './agents-skills-tasks-types';

function exportedTask(overrides: Partial<ExportedTask> = {}): ExportedTask {
    return {
        __kind: 'task',
        slug: 'T-1',
        title: 'Pick the January book',
        description: null,
        status: 'backlog',
        priority: 'p1',
        labels: null,
        missionSourceId: null,
        ideaSourceId: null,
        workSourceId: null,
        parentTaskSlug: null,
        isRecurring: false,
        recurrenceRule: null,
        recurrenceTimezone: null,
        recurrenceEndsAt: null,
        recurrenceMaxOccurrences: null,
        parentRecurringTaskSlug: null,
        assignees: [],
        reviewers: [],
        approvers: [],
        requireAllApprovers: true,
        createdAt: '2026-12-01T09:00:00.000Z',
        ...overrides,
    };
}

const comment = (body: string) => ({
    authorType: 'user' as const,
    authorIdentifier: 'lena.hart',
    body,
    createdAt: '2026-12-02T09:00:00.000Z',
});

describe('what an imported Task leaves behind', () => {
    it('names nothing for a backlog Task with no chat, people, links or schedule', () => {
        expect(taskPartsLeftBehind(exportedTask())).toEqual([]);
        expect(importedTaskWarning(exportedTask(), 'T-4')).toBeUndefined();
    });

    it('names a status other than backlog, the chat and the people, with their counts', () => {
        const task = exportedTask({
            status: 'todo',
            chat: [comment('First pick?'), comment('Agreed.')],
            assignees: [{ type: 'agent', identifier: 'reading-coach' }],
            reviewers: [
                { type: 'user', identifier: 'lena.hart' },
                { type: 'user', identifier: 'omar.vance' },
            ],
            approvers: [{ type: 'user', identifier: 'lena.hart' }],
        });

        expect(taskPartsLeftBehind(task)).toEqual([
            'its status "todo"',
            'its 2 chat messages',
            'its assignee',
            'its 2 reviewers',
            'its approver',
        ]);
    });

    it('names the Work, Mission, Idea and parent links and the repeat schedule', () => {
        const task = exportedTask({
            workSourceId: 'work-1',
            missionSourceId: 'mission-1',
            ideaSourceId: 'idea-1',
            parentTaskSlug: 'T-9',
            isRecurring: true,
        });

        expect(taskPartsLeftBehind(task)).toEqual([
            'its Work',
            'its Mission',
            'its Idea',
            'its parent Task',
            'its repeat schedule',
        ]);
    });

    it('reads a hand-edited row without failing', () => {
        const task = exportedTask({
            status: 42 as never,
            chat: 'none' as never,
            assignees: undefined as never,
        });

        expect(taskPartsLeftBehind(task)).toEqual([]);
    });

    it('says what the Task lost and the number it has now', () => {
        const task = exportedTask({
            status: 'done',
            chat: [comment('Booked.')],
            assignees: [{ type: 'agent', identifier: 'reading-coach' }],
        });

        expect(importedTaskWarning(task, 'T-2')).toBe(
            'T-1: imported as T-2 without its status "done", its chat message and its assignee',
        );
        expect(importedTaskWarning(task, 'T-1')).toBe(
            'T-1: imported without its status "done", its chat message and its assignee',
        );
        expect(importedTaskWarning(exportedTask({ workSourceId: 'work-1' }), undefined)).toBe(
            'T-1: imported without its Work',
        );
    });
});
