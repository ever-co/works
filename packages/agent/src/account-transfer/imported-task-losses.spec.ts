import {
    NOTHING_RESTORED,
    TASK_LOSS_LINE_LIMIT,
    taskLossLines,
    taskPartsLeftBehind,
} from './imported-task-losses';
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

const chatOf = (count: number) =>
    Array.from({ length: count }, (_, index) => comment(`Note ${index + 1}`));

describe('what an imported Task leaves behind', () => {
    it('names nothing for a backlog Task with no chat, people, links or schedule', () => {
        expect(taskPartsLeftBehind(exportedTask())).toEqual([]);
        expect(taskLossLines([{ task: exportedTask(), importedSlug: 'T-4' }])).toEqual([]);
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

    it('names only what the import did not give back', () => {
        const task = exportedTask({
            status: 'done',
            chat: chatOf(5),
            assignees: [
                { type: 'agent', identifier: 'a-old-1' },
                { type: 'user', identifier: 'u-old-2' },
            ],
            parentTaskSlug: 'T-4',
            workSourceId: 'w-old-1',
        });

        expect(
            taskPartsLeftBehind(task, {
                status: true,
                chatMessages: 3,
                assignees: 1,
                parent: true,
                extraRepos: 0,
            }),
        ).toEqual(['2 of its 5 chat messages', '1 of its 2 assignees', 'its Work']);
    });

    it('counts the older chat messages the export left out of the file', () => {
        const task = exportedTask({ chat: chatOf(500), chatMessagesLeftOut: 242 });
        const restored = { ...NOTHING_RESTORED, chatMessages: 500 };

        expect(taskPartsLeftBehind(task, restored)).toEqual(['242 of its 742 chat messages']);
        expect(taskPartsLeftBehind(exportedTask({ chatMessagesLeftOut: 3 }))).toEqual([
            'its 3 chat messages',
        ]);
    });

    it('names the extra repositories the account has no connection for', () => {
        const repo = (repoConnectionId: string) => ({ repoConnectionId, mountDir: null });
        const one = exportedTask({ extraRepos: [repo('c-docs')] });
        const three = exportedTask({ extraRepos: [repo('c-docs'), repo('c-site'), repo('c-api')] });

        expect(taskPartsLeftBehind(one)).toEqual(['its extra repository']);
        expect(taskPartsLeftBehind(three)).toEqual(['its 3 extra repositories']);
        expect(taskPartsLeftBehind(three, { ...NOTHING_RESTORED, extraRepos: 2 })).toEqual([
            '1 of its 3 extra repositories',
        ]);
        expect(taskPartsLeftBehind(three, { ...NOTHING_RESTORED, extraRepos: 3 })).toEqual([]);
        expect(taskPartsLeftBehind(exportedTask({ extraRepos: null }))).toEqual([]);
    });

    it('reads a left-out count that is not a whole number above zero as none', () => {
        for (const chatMessagesLeftOut of [-4, 2.5, Number.NaN, '7' as unknown as number]) {
            expect(taskPartsLeftBehind(exportedTask({ chatMessagesLeftOut }))).toEqual([]);
        }
    });

    it('names nothing for a Task the import gave back whole', () => {
        const task = exportedTask({ status: 'cancelled', chat: chatOf(2), parentTaskSlug: 'T-4' });
        const restored = { ...NOTHING_RESTORED, status: true, chatMessages: 2, parent: true };

        expect(taskPartsLeftBehind(task, restored)).toEqual([]);
        expect(taskLossLines([{ task, importedSlug: 'T-9', restored }])).toEqual([]);
    });

    it('says what a Task lost and the number it has now, its status included', () => {
        const task = exportedTask({
            status: 'done',
            chat: [comment('Booked.')],
            assignees: [{ type: 'agent', identifier: 'reading-coach' }],
        });

        expect(taskLossLines([{ task, importedSlug: 'T-2' }])).toEqual([
            'Task T-1: imported as T-2 without its status "done", its chat message and its assignee',
        ]);
        expect(taskLossLines([{ task, importedSlug: 'T-1' }])).toEqual([
            'Task T-1: imported without its status "done", its chat message and its assignee',
        ]);
        expect(
            taskLossLines([
                { task: exportedTask({ workSourceId: 'work-1' }), importedSlug: undefined },
            ]),
        ).toEqual(['Task T-1: imported without its Work']);
    });

    it('counts the Tasks that lost only their status in one line, before the others', () => {
        const done = (slug: string) => ({
            task: exportedTask({ slug, status: 'done' }),
            importedSlug: slug,
        });
        const chatted = {
            task: exportedTask({ slug: 'T-9', chat: [comment('Booked.')] }),
            importedSlug: 'T-9',
        };

        expect(taskLossLines([done('T-1'), chatted, done('T-2'), done('T-3')])).toEqual([
            '3 Tasks start in the backlog: an import does not carry their status',
            'Task T-9: imported without its chat message',
        ]);
        expect(taskLossLines([done('T-1')])).toEqual([
            '1 Task starts in the backlog: an import does not carry its status',
        ]);
    });

    it('gives a line of its own to at most the limit of Tasks and counts the rest', () => {
        const chatted = Array.from({ length: TASK_LOSS_LINE_LIMIT + 5 }, (_, index) => ({
            task: exportedTask({ slug: `T-${index + 1}`, chat: [comment('Booked.')] }),
            importedSlug: `T-${index + 1}`,
        }));

        const lines = taskLossLines(chatted);

        expect(lines).toHaveLength(TASK_LOSS_LINE_LIMIT + 1);
        expect(lines[0]).toBe('Task T-1: imported without its chat message');
        expect(lines[TASK_LOSS_LINE_LIMIT]).toBe(
            '5 more Tasks were imported without part of what they carried',
        );
        expect(taskLossLines(chatted.slice(0, 3), 2)[2]).toBe(
            '1 more Task was imported without part of what it carried',
        );
    });
});
