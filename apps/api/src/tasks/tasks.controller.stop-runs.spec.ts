jest.mock('@ever-works/agent/tasks-domain', () => ({
    TasksService: class {},
    TaskChatService: class {},
    TaskReviewRejectionService: class {},
    TaskWorkspaceService: class {},
    TaskPrStatusService: class {},
    TaskStatus: { TODO: 'todo', DONE: 'done', CANCELLED: 'cancelled' },
    TaskPriority: { P3: 'p3' },
    RUN_BATCH_MAX_TASKS: 20,
}));
jest.mock('@ever-works/agent/database', () => ({
    PluginUsageRepository: class {},
    AgentRepository: class {},
    ownershipScopeOf: () => ({ tenantId: null, organizationId: null }),
}));
jest.mock('@ever-works/agent/services', () => ({ DecisionConflictService: class {} }));
jest.mock('@ever-works/agent/activity-log', () => ({ ActivityLogService: class {} }));
jest.mock('@ever-works/agent/agents', () => ({ AgentEscalationService: class {} }));

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TasksController } from './tasks.controller';

/** Cancelling a Task ends its runs only for a caller that asks for it. */
describe('TasksController.transition with stopRuns', () => {
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const auth = { userId } as never;
    const taskId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const scope = { tenantId: null, organizationId: null };
    const task = { id: taskId, status: 'cancelled' };
    const liveRuns = [{ id: 'run-1', agentId: 'agent-1', agentName: 'Nora' }];

    function build() {
        const service = {
            transition: jest.fn().mockResolvedValue({ ...task }),
            cancelWithRuns: jest
                .fn()
                .mockResolvedValue({ task: { ...task }, stoppedRuns: 1, liveRuns }),
        };
        const none = {} as never;
        const controller = new TasksController(
            service as never,
            none,
            none,
            none,
            none,
            none,
            none,
            none,
            none,
            { getScope: () => scope } as never,
        );
        const move = (body: object, req?: object) =>
            controller.transition(auth, taskId, body as never, req as never);
        return { move, service };
    }

    it('says how many runs it ended and which ones still work', async () => {
        const { move, service } = build();

        const answer = await move({ to: 'cancelled', stopRuns: 'waiting' });

        expect(service.cancelWithRuns).toHaveBeenCalledWith(
            userId,
            taskId,
            'waiting',
            { force: false },
            scope,
        );
        expect(answer).toEqual({ ...task, stoppedRuns: 1, liveRuns });
    });

    it('touches no run without the field, and answers as before', async () => {
        const { move, service } = build();

        const answer = await move({ to: 'cancelled' });

        expect(service.cancelWithRuns).not.toHaveBeenCalled();
        expect(answer).toEqual(task);
    });

    it('refuses it for another status and for a synced move', async () => {
        const { move } = build();
        await expect(move({ to: 'done', stopRuns: 'all' })).rejects.toBeInstanceOf(
            BadRequestException,
        );
        await expect(
            move({ to: 'cancelled', mode: 'sync', stopRuns: 'all' }),
        ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses it for a run that moves its own Task', async () => {
        const { move, service } = build();
        const runToken = { fleetRunCredential: { jobId: 'job-1', organizationId: 'org-1' } };
        await expect(move({ to: 'cancelled', stopRuns: 'all' }, runToken)).rejects.toBeInstanceOf(
            ForbiddenException,
        );
        expect(service.cancelWithRuns).not.toHaveBeenCalled();
    });
});
