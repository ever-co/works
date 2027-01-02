import type { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { NotificationService } from '../../notifications/notification.service';
import { TaskStatus, type Task } from '../../entities/task.entity';
import { AgentTaskNoticeService, isAgentHandover } from '../agent-task-notice.service';
import { TaskTransitionService } from '../task-transition.service';
import type { TransitionOptions } from '../task-transition.service';

const TASK = {
    id: 'task-1',
    userId: 'owner-1',
    slug: 'T-1',
    title: 'Fix login',
    status: TaskStatus.IN_REVIEW,
    latestRunId: 'run-1',
} as Task;

describe('AgentTaskNoticeService', () => {
    function build(run: Record<string, unknown> = {}) {
        const notifications = {
            notifyAgentTaskCompleted: jest.fn().mockResolvedValue(true),
            notifyAgentRunFinished: jest.fn().mockResolvedValue(undefined),
        };
        const runs = {
            findById: jest.fn().mockResolvedValue({
                id: 'run-1',
                agentId: 'agent-1',
                userId: 'user-1',
                status: 'completed',
                triggerKind: 'task',
                attentionReason: null,
                ...run,
            }),
        };
        const agents = { findById: jest.fn().mockResolvedValue({ id: 'agent-1', name: 'Nova' }) };
        const service = new AgentTaskNoticeService(
            runs as unknown as AgentRunRepository,
            agents as unknown as AgentRepository,
            notifications as unknown as NotificationService,
        );
        jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
        return { service, notifications };
    }

    it('tells the owner of the Task which run handed it over', async () => {
        const { service, notifications } = build();

        await expect(service.tellHandover(TASK)).resolves.toBe(true);

        expect(notifications.notifyAgentTaskCompleted).toHaveBeenCalledWith({
            userId: 'owner-1',
            taskId: 'task-1',
            taskTitle: 'Fix login',
            waitsForReview: true,
            runId: 'run-1',
        });
    });

    it('answers false when the owner could not be told', async () => {
        const { service, notifications } = build();
        notifications.notifyAgentTaskCompleted.mockRejectedValue(new Error('no database'));

        await expect(service.tellHandover(TASK)).resolves.toBe(false);
    });

    it('answers false when the owner sees no new notification', async () => {
        const { service, notifications } = build();
        notifications.notifyAgentTaskCompleted.mockResolvedValue(false);

        await expect(service.tellHandover(TASK)).resolves.toBe(false);
    });

    it('tells that a run on a Task is over', async () => {
        const { service, notifications } = build();

        await service.tellRunOver('run-1');

        expect(notifications.notifyAgentRunFinished.mock.calls).toEqual([
            [{ userId: 'user-1', runId: 'run-1', agentName: 'Nova' }],
        ]);
    });

    it.each([
        ['failed', { status: 'failed' }],
        ['was parked half-way', { attentionReason: 'stale-parked' }],
        ['ended with a question', { awaitingInput: true }],
        ['answered in the chat of the Task', { triggerKind: 'chat' }],
    ])('says nothing about a run that %s', async (_name, run) => {
        const { service, notifications } = build(run);

        await service.tellRunOver('run-1');

        expect(notifications.notifyAgentRunFinished).not.toHaveBeenCalled();
    });

    it('does not count accepted work as handed over again', () => {
        expect(isAgentHandover(TaskStatus.IN_PROGRESS, TaskStatus.IN_REVIEW)).toBe(true);
        expect(isAgentHandover(TaskStatus.IN_PROGRESS, TaskStatus.DONE)).toBe(true);
        expect(isAgentHandover(TaskStatus.IN_REVIEW, TaskStatus.DONE)).toBe(false);
        expect(isAgentHandover(TaskStatus.TODO, TaskStatus.IN_PROGRESS)).toBe(false);
    });
});

describe('TaskTransitionService: an Agent hands a Task over', () => {
    async function move(opts: TransitionOptions, isTold = true) {
        const emit = jest.fn().mockResolvedValue(undefined);
        const tellHandover = jest.fn().mockResolvedValue(isTold);
        const tasks = {
            casUpdateStatus: jest.fn().mockResolvedValue(true),
            findById: jest.fn().mockResolvedValue(TASK),
        };
        const service = new TaskTransitionService(
            tasks as never,
            { findByTaskId: jest.fn().mockResolvedValue([]) } as never,
            { allApproved: jest.fn().mockResolvedValue(true) } as never,
            undefined,
            { findLatestForTask: jest.fn().mockResolvedValue(null) } as never,
            undefined,
            { emit } as never,
        );
        Object.assign(service, { agentTaskNotices: { tellHandover } });

        const moved = await service.transition(
            { ...TASK, status: TaskStatus.IN_PROGRESS } as Task,
            TaskStatus.IN_REVIEW,
            opts,
        );
        return { emit, tellHandover, moved };
    }

    it('tells the owner once, not a second time as a watcher', async () => {
        const { emit, tellHandover } = await move({ actorType: 'agent' });

        expect(tellHandover.mock.calls).toEqual([[TASK]]);
        expect(emit.mock.calls).toEqual([
            ['task_status_changed', expect.objectContaining({ alreadyToldUserId: 'owner-1' })],
        ]);
    });

    it('keeps the notification of a watching owner when the new one failed', async () => {
        const { emit, moved } = await move({ actorType: 'agent' }, false);

        expect(moved.status).toBe(TaskStatus.IN_REVIEW);
        expect(emit).toHaveBeenCalledWith(
            'task_status_changed',
            expect.objectContaining({ alreadyToldUserId: undefined }),
        );
    });

    it.each<[string, TransitionOptions]>([
        ['the move of a person', { actorType: 'user' }],
        ['a merged pull request', { actorType: 'agent', livePullRequestHeadSha: 'a1b2c3d' }],
        ['a status given back after a block', { actorType: 'agent', automaticRestore: true }],
    ])('changes nothing for %s', async (_name, opts) => {
        const { emit, tellHandover } = await move(opts);

        expect(tellHandover).not.toHaveBeenCalled();
        expect(emit).toHaveBeenCalledWith(
            'task_status_changed',
            expect.objectContaining({ alreadyToldUserId: undefined }),
        );
    });
});
