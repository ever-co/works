import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    addAgentAssignee: vi.fn(),
    getAgent: vi.fn(),
    assignTask: vi.fn(),
    ApiResponseError: class ApiResponseError extends Error {
        constructor(public readonly statusCode: number) {
            super('refused');
        }
    },
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: mocks.ApiResponseError }));
vi.mock('@/lib/api/tasks', () => ({
    tasksAPI: {
        list: mocks.list,
        get: mocks.get,
        create: mocks.create,
        addAgentAssignee: mocks.addAgentAssignee,
    },
}));
vi.mock('@/lib/api/agents', () => ({
    agentsAPI: { get: mocks.getAgent, assignTask: mocks.assignTask },
}));

import { assignTaskToAgentAction, searchOpenTasksAction } from './agent-tasks';

const TASK = { id: 'task-1', slug: 'TSK-1', title: 'Ship the pricing page', status: 'todo' };

describe('giving a Task to an Agent', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.get.mockResolvedValue(TASK);
        mocks.create.mockResolvedValue(TASK);
        mocks.addAgentAssignee.mockResolvedValue({ id: 'row-1' });
        mocks.assignTask.mockResolvedValue({ runId: 'run-1' });
    });

    it('makes the Agent an assignee before its run starts', async () => {
        const order: string[] = [];
        mocks.addAgentAssignee.mockImplementation(async () => order.push('assignee'));
        mocks.assignTask.mockImplementation(async () => {
            order.push('run');
            return { runId: 'run-1' };
        });

        const result = await assignTaskToAgentAction('agent-1', { taskId: 'task-1' });

        expect(order).toEqual(['assignee', 'run']);
        expect(result).toEqual({
            ok: true,
            task: { id: 'task-1', title: 'Ship the pricing page' },
            start: 'started',
        });
    });

    it('starts a Task the Agent is assigned to already', async () => {
        mocks.addAgentAssignee.mockRejectedValue(new mocks.ApiResponseError(409));

        const result = await assignTaskToAgentAction('agent-1', { taskId: 'task-1' });

        expect(result).toMatchObject({ ok: true, start: 'started' });
    });

    it('starts nothing when the Agent may not have the Task', async () => {
        mocks.addAgentAssignee.mockRejectedValue(new mocks.ApiResponseError(400));

        const result = await assignTaskToAgentAction('agent-1', { taskId: 'task-1' });

        expect(result).toEqual({ ok: false, reason: 'failed' });
        expect(mocks.assignTask).not.toHaveBeenCalled();
    });

    it.each([
        [{ runId: 'run-1', queued: true, queuedReason: 'agent-paused' }, 'waitsForResume'],
        [{ runId: 'run-1', queued: true, queuedReason: 'concurrency-limit' }, 'waitsForPlace'],
        [{ runId: 'run-1', queued: true, queuedReason: 'insufficient-credits' }, 'waits'],
    ])('says what a run that has to wait waits for', async (run, start) => {
        mocks.assignTask.mockResolvedValue(run);

        const result = await assignTaskToAgentAction('agent-1', { taskId: 'task-1' });

        expect(result).toMatchObject({ ok: true, start });
    });

    it('creates a new Task in the Work of the Agent and hands it back when giving it fails', async () => {
        mocks.getAgent.mockResolvedValue({ id: 'agent-1', scope: 'work', workId: 'work-1' });
        mocks.addAgentAssignee.mockRejectedValue(new mocks.ApiResponseError(500));

        const result = await assignTaskToAgentAction('agent-1', { title: '  Compare hosts ' });

        expect(mocks.create).toHaveBeenCalledWith({ title: 'Compare hosts', workId: 'work-1' });
        expect(result).toEqual({ ok: false, reason: 'createdNotAssigned', created: TASK });
    });

    it('offers open Tasks only, and no repeating ones', async () => {
        mocks.list.mockResolvedValue({
            data: [TASK, { ...TASK, id: 'task-2', isRecurring: true }],
            meta: { total: 2, limit: 20, offset: 0 },
        });

        const result = await searchOpenTasksAction(' pricing ');

        expect(mocks.list).toHaveBeenCalledWith({
            status: ['backlog', 'todo', 'in_progress', 'in_review', 'blocked'],
            limit: 20,
            search: 'pricing',
        });
        expect(result).toEqual({ ok: true, tasks: [TASK], hasMore: false });
    });

    it('says when there are more open Tasks than it gives', async () => {
        mocks.list.mockResolvedValue({
            data: [TASK],
            meta: { total: 21, limit: 20, offset: 0 },
        });

        expect(await searchOpenTasksAction('')).toEqual({ ok: true, tasks: [TASK], hasMore: true });
    });
});
