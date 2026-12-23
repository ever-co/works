import type { Task } from '../entities/task.entity';
import type { CreateTaskInput, CreateTaskOptions } from '../tasks-domain/tasks.service';
import { AgentsSkillsTasksImportService } from './agents-skills-tasks-import.service';
import type {
    AccountExportV2Tail,
    ExportedTask,
    ExportedTaskChatMessage,
} from './agents-skills-tasks-types';

/** An import that gives back what a Task of the file carried. */
describe('AgentsSkillsTasksImportService: restoring Tasks', () => {
    interface Bound {
        taskRows?: boolean;
        taskChat?: boolean;
    }

    function makeSvc(bound: Bound = { taskRows: true, taskChat: true }) {
        const agentExport = { importOne: jest.fn() };
        const skillsService = { create: jest.fn() };
        let created = 0;
        const tasksService = {
            create: jest.fn(
                async (
                    _userId: string,
                    input: CreateTaskInput,
                    _scope?: unknown,
                    options?: CreateTaskOptions,
                ) => {
                    created += 1;
                    const row = {
                        id: `t-new-${created}`,
                        slug: `T-${created}`,
                        title: input.title,
                    };
                    await options?.withinCreate?.(row as Task, undefined);
                    return row;
                },
            ),
            update: jest.fn(async () => ({})),
            addAssignee: jest.fn(async () => ({})),
        };
        const taskRows = { restoreFinishTime: jest.fn(async () => undefined) };
        const taskChat = { insertMany: jest.fn(async (rows: unknown[]) => rows.length) };
        const svc = new AgentsSkillsTasksImportService(
            agentExport as any,
            skillsService as any,
            tasksService as any,
            undefined,
            undefined,
            undefined,
            bound.taskRows ? (taskRows as any) : undefined,
            bound.taskChat ? (taskChat as any) : undefined,
        );
        return { svc, agentExport, tasksService, taskRows, taskChat };
    }

    function makeTask(overrides: Partial<ExportedTask> = {}): ExportedTask {
        return {
            __kind: 'task',
            slug: 'T-1',
            title: 'Plan the reading list',
            description: null,
            status: 'backlog',
            priority: 'p3',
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
            createdAt: '2026-07-01T00:00:00.000Z',
            ...overrides,
        };
    }

    function chatMessage(body: string, authorName?: string): ExportedTaskChatMessage {
        return {
            authorType: 'user',
            authorIdentifier: 'u-old',
            authorName,
            body,
            createdAt: '2026-11-02T10:00:00.000Z',
        };
    }

    function tailOf(tasks: ExportedTask[]): AccountExportV2Tail {
        return { tasks } as AccountExportV2Tail;
    }

    it('creates the Tasks in the order of their old numbers', async () => {
        const { svc, tasksService } = makeSvc();

        await svc.importTail(
            'u1',
            tailOf([
                makeTask({ slug: 'T-12', title: 'Twelve' }),
                makeTask({ slug: 'T-3', title: 'Three' }),
                makeTask({ slug: 'T-7', title: 'Seven' }),
            ]),
            { importTasks: true },
        );

        const titles = tasksService.create.mock.calls.map((call) => call[1].title);
        expect(titles).toEqual(['Three', 'Seven', 'Twelve']);
    });

    it('keeps a done Task done, with its finish time written as its last change too', async () => {
        const { svc, tasksService, taskRows } = makeSvc();

        const summary = await svc.importTail(
            'u1',
            tailOf([makeTask({ status: 'done', completedAt: '2026-11-20T09:00:00.000Z' })]),
            { importTasks: true },
        );

        expect(tasksService.create.mock.calls[0][1].status).toBe('done');
        expect(taskRows.restoreFinishTime).toHaveBeenCalledWith(
            't-new-1',
            new Date('2026-11-20T09:00:00.000Z'),
            undefined,
        );
        expect(summary.tasks.leftBehind).toEqual([]);
    });

    it('gives a done Task without a valid finish time the time of the import, and a cancelled one none', async () => {
        const { svc, tasksService, taskRows } = makeSvc();
        const before = Date.now();

        await svc.importTail(
            'u1',
            tailOf([
                makeTask({ slug: 'T-1', status: 'cancelled', completedAt: null }),
                makeTask({ slug: 'T-2', status: 'done', completedAt: '2999-01-01T00:00:00.000Z' }),
                makeTask({
                    slug: 'T-3',
                    status: 'cancelled',
                    completedAt: '2026-10-01T09:00:00.000Z',
                }),
            ]),
            { importTasks: true },
        );

        expect(tasksService.create.mock.calls[0][1].status).toBe('cancelled');
        expect(tasksService.create.mock.calls[0][3]).toBeUndefined();
        const written = new Map(
            (taskRows.restoreFinishTime.mock.calls as unknown as Array<[string, Date]>).map(
                ([id, time]) => [id, time],
            ),
        );
        expect(written.has('t-new-1')).toBe(false);
        expect(written.get('t-new-2')!.getTime()).toBeGreaterThanOrEqual(before);
        expect(written.get('t-new-2')!.getTime()).toBeLessThanOrEqual(Date.now());
        expect(written.get('t-new-3')!.toISOString()).toBe('2026-10-01T09:00:00.000Z');
    });

    it('starts an open Task in the backlog and says so', async () => {
        const { svc, tasksService, taskRows } = makeSvc();

        const summary = await svc.importTail('u1', tailOf([makeTask({ status: 'in_progress' })]), {
            importTasks: true,
        });

        expect(tasksService.create.mock.calls[0][1].status).toBeUndefined();
        expect(taskRows.restoreFinishTime).not.toHaveBeenCalled();
        expect(summary.tasks.leftBehind).toEqual([
            '1 Task starts in the backlog: an import does not carry its status',
        ]);
    });

    it("writes a Task's chat as the importer, each message with its author's name", async () => {
        const { svc, taskChat } = makeSvc();

        const summary = await svc.importTail(
            'u1',
            tailOf([
                makeTask({
                    chat: [
                        chatMessage('Booked the room.', 'lena.hart'),
                        chatMessage('Thanks!', 'Omar Vance'),
                    ],
                }),
            ]),
            { importTasks: true },
        );

        expect(taskChat.insertMany).toHaveBeenCalledTimes(1);
        const rows = taskChat.insertMany.mock.calls[0][0] as Array<{
            body: string;
            authorId: string;
        }>;
        expect(rows.map((row) => row.body)).toEqual([
            'lena.hart: Booked the room.',
            'Omar Vance: Thanks!',
        ]);
        expect(rows.every((row) => row.authorId === 'u1')).toBe(true);
        expect(summary.tasks.leftBehind).toEqual([]);
    });

    it('lists the chat messages a Task did not get back', async () => {
        const { svc } = makeSvc();

        const summary = await svc.importTail(
            'u1',
            tailOf([makeTask({ chat: [chatMessage('Booked the room.'), chatMessage('   ')] })]),
            { importTasks: true },
        );

        expect(summary.tasks.leftBehind).toEqual([
            'Task T-1: imported without 1 of its 2 chat messages',
        ]);
    });

    it('passes over a chat entry that is not a message, and keeps the rest of the Task', async () => {
        const { svc, tasksService, taskChat } = makeSvc();
        const damaged = [
            null,
            'Thanks!',
            chatMessage('Booked the room.'),
        ] as unknown as ExportedTaskChatMessage[];

        const summary = await svc.importTail(
            'u1',
            tailOf([
                makeTask({ slug: 'T-5' }),
                makeTask({ slug: 'T-2', parentTaskSlug: 'T-5', chat: damaged }),
            ]),
            { importTasks: true },
        );

        expect(summary.tasks.imported).toBe(2);
        expect(summary.tasks.errors).toEqual([]);
        expect(tasksService.update).toHaveBeenCalledWith('u1', 't-new-1', {
            parentTaskId: 't-new-2',
        });
        const written = taskChat.insertMany.mock.calls.flatMap(
            ([rows]) => rows as Array<{ body: string }>,
        );
        expect(written.map((row) => row.body)).toEqual(['Booked the room.']);
        expect(summary.tasks.leftBehind).toEqual([
            'Task T-2: imported as T-1 without 2 of its 3 chat messages',
        ]);
    });

    it('keeps the Task when its chat cannot be written, and lists the chat', async () => {
        const { svc, taskChat } = makeSvc();
        taskChat.insertMany.mockRejectedValue(new Error('database unavailable'));

        const summary = await svc.importTail(
            'u1',
            tailOf([makeTask({ chat: [chatMessage('Booked the room.'), chatMessage('Thanks!')] })]),
            { importTasks: true },
        );

        expect(summary.tasks.imported).toBe(1);
        expect(summary.tasks.errors).toEqual([]);
        expect(summary.tasks.leftBehind).toEqual([
            'Task T-1: imported without its 2 chat messages',
        ]);
    });

    it('writes the chat of many Tasks together, and a message that fails loses only itself', async () => {
        const { svc, taskChat } = makeSvc();
        taskChat.insertMany.mockImplementation(async (rows: unknown[]) => {
            const bodies = (rows as Array<{ body: string }>).map((row) => row.body);
            if (bodies.includes('Lost on the way.')) {
                throw new Error('value too long');
            }
            return rows.length;
        });

        const summary = await svc.importTail(
            'u1',
            tailOf([
                makeTask({
                    slug: 'T-1',
                    chat: [chatMessage('Booked the room.'), chatMessage('Thanks!')],
                }),
                makeTask({
                    slug: 'T-2',
                    chat: [chatMessage('Lost on the way.'), chatMessage('Sent.')],
                }),
            ]),
            { importTasks: true },
        );

        const firstWrite = taskChat.insertMany.mock.calls[0][0] as Array<{ taskId: string }>;
        expect(firstWrite.map((row) => row.taskId)).toEqual([
            't-new-1',
            't-new-1',
            't-new-2',
            't-new-2',
        ]);
        expect(taskChat.insertMany).toHaveBeenCalledTimes(5);
        expect(summary.tasks.leftBehind).toEqual([
            'Task T-2: imported without 1 of its 2 chat messages',
        ]);
    });

    it('puts a Task under its parent from the same file, whatever their order', async () => {
        const { svc, tasksService } = makeSvc();

        const summary = await svc.importTail(
            'u1',
            tailOf([makeTask({ slug: 'T-5' }), makeTask({ slug: 'T-2', parentTaskSlug: 'T-5' })]),
            { importTasks: true },
        );

        expect(tasksService.update).toHaveBeenCalledTimes(1);
        expect(tasksService.update).toHaveBeenCalledWith('u1', 't-new-1', {
            parentTaskId: 't-new-2',
        });
        expect(summary.tasks.leftBehind).toEqual([]);
    });

    it('lists a parent link that failed and writes the finish time again after it', async () => {
        const { svc, tasksService, taskRows } = makeSvc();
        tasksService.update.mockRejectedValue(new Error('would create a sub-task cycle'));

        const summary = await svc.importTail(
            'u1',
            tailOf([
                makeTask({
                    slug: 'T-1',
                    status: 'done',
                    completedAt: '2026-11-20T09:00:00.000Z',
                    parentTaskSlug: 'T-2',
                }),
                makeTask({ slug: 'T-2' }),
            ]),
            { importTasks: true },
        );

        expect(summary.tasks.leftBehind).toEqual(['Task T-1: imported without its parent Task']);
        expect(taskRows.restoreFinishTime).toHaveBeenCalledTimes(2);
        expect(taskRows.restoreFinishTime).toHaveBeenLastCalledWith(
            't-new-1',
            new Date('2026-11-20T09:00:00.000Z'),
        );
    });

    it('lists a parent that did not come in with the file', async () => {
        const { svc, tasksService } = makeSvc();

        const summary = await svc.importTail('u1', tailOf([makeTask({ parentTaskSlug: 'T-99' })]), {
            importTasks: true,
        });

        expect(tasksService.update).not.toHaveBeenCalled();
        expect(summary.tasks.leftBehind).toEqual(['Task T-1: imported without its parent Task']);
    });

    it('assigns a Task again to an Agent that came in with the same file', async () => {
        const { svc, agentExport, tasksService } = makeSvc();
        agentExport.importOne.mockResolvedValue({ created: { id: 'a-new-1' }, warnings: [] });
        const tail = {
            agents: [{ meta: { sourceAgentId: 'a-old-1' }, identity: { slug: 'scout' } }],
            tasks: [
                makeTask({
                    assignees: [
                        { type: 'agent', identifier: 'a-old-1' },
                        { type: 'user', identifier: 'u-old-2' },
                    ],
                }),
            ],
        } as unknown as AccountExportV2Tail;

        const summary = await svc.importTail('u1', tail, { importAgents: true, importTasks: true });

        expect(tasksService.addAssignee).toHaveBeenCalledTimes(1);
        expect(tasksService.addAssignee).toHaveBeenCalledWith('u1', 't-new-1', 'agent', 'a-new-1');
        expect(summary.tasks.leftBehind).toEqual([
            'Task T-1: imported without 1 of its 2 assignees',
        ]);
    });

    it('assigns no Agent the file did not bring', async () => {
        const { svc, tasksService } = makeSvc();

        const summary = await svc.importTail(
            'u1',
            tailOf([makeTask({ assignees: [{ type: 'agent', identifier: 'a-old-9' }] })]),
            { importTasks: true },
        );

        expect(tasksService.addAssignee).not.toHaveBeenCalled();
        expect(summary.tasks.leftBehind).toEqual(['Task T-1: imported without its assignee']);
    });

    it('starts a done Task in the backlog when its finish time cannot be written', async () => {
        const { svc, tasksService } = makeSvc({});

        const summary = await svc.importTail('u1', tailOf([makeTask({ status: 'done' })]), {
            importTasks: true,
        });

        expect(tasksService.create.mock.calls[0][1].status).toBeUndefined();
        expect(summary.tasks.leftBehind).toEqual([
            '1 Task starts in the backlog: an import does not carry its status',
        ]);
    });
});
