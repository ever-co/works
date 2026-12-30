// The barrels are stubbed for the same reason as in `tasks.controller.pr-insights.spec.ts`.
jest.mock('@ever-works/agent/tasks-domain', () => ({
    TasksService: class {},
    TaskChatService: class {},
    TaskWorkspaceService: class {},
    TaskPrStatusService: class {},
    TaskDeliveryService: class {},
    TaskStatus: {},
    TaskPriority: {},
    RUN_BATCH_MAX_TASKS: 20,
}));
jest.mock('@ever-works/agent/database', () => ({
    PluginUsageRepository: class {},
    AgentRepository: class {},
}));
jest.mock('@ever-works/agent/services', () => ({ DecisionConflictService: class {} }));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TasksController } from './tasks.controller';

/**
 * Ana reads the parts of a Task that Ben owns. Which people pass each check is pinned with real
 * rows in `packages/agent/.../tasks.service.colleague-parts.integration.spec.ts`; here, that
 * every route asks for the right one before it reads anything.
 */
describe('TasksController: the parts of a Task of somebody else', () => {
    const ana = { userId: 'ana' } as never;
    const ben = { userId: 'ben' } as never;
    const scope = {
        tenantId: '11111111-1111-4111-8111-111111111111',
        organizationId: '22222222-2222-4222-8222-222222222222',
    };
    const task = {
        id: 'task-1',
        userId: 'ben',
        workId: 'work-1',
        title: 'Launch the shop',
        description: null,
        ...scope,
    };

    function make() {
        const service = {
            getOne: jest.fn().mockRejectedValue(new NotFoundException()),
            getReadable: jest.fn().mockResolvedValue(task),
            getReadableWithWork: jest.fn().mockResolvedValue(task),
        };
        const usage = {
            getTotalSpendCentsForTask: jest.fn().mockResolvedValue(1250),
            getRunSpendLines: jest.fn().mockResolvedValue([]),
        };
        const conflicts = {
            checkIntent: jest.fn().mockResolvedValue({ conflicts: [], scanned: 0 }),
        };
        const containment = {
            describeForTask: jest.fn().mockResolvedValue({ containment: null }),
        };
        const controller = Object.create(TasksController.prototype) as TasksController;
        Object.assign(controller, {
            service,
            pluginUsage: usage,
            decisionConflicts: conflicts,
            containment,
            scopeContext: { getScope: () => scope },
        });
        return { controller, service, usage, conflicts, containment };
    }

    it('shows a member of the Work what the Task cost, without the computers of the owner', async () => {
        const { controller, service, containment } = make();

        await expect(controller.spend(ana, 'task-1')).resolves.toMatchObject({ totalCents: 1250 });
        await expect(controller.cost(ana, 'task-1')).resolves.toMatchObject({ totalCents: 1250 });

        expect(service.getReadableWithWork).toHaveBeenCalledWith('ana', 'task-1', scope);
        expect(containment.describeForTask).not.toHaveBeenCalled();
    });

    it('still tells the owner where the runs ran', async () => {
        const { controller, containment } = make();

        await controller.cost(ben, 'task-1');

        expect(containment.describeForTask).toHaveBeenCalledWith({ ...task, viewerUserId: 'ben' });
    });

    it('reads no money for a reader who is refused', async () => {
        const { controller, service, usage } = make();
        service.getReadableWithWork.mockRejectedValue(new ForbiddenException());

        await expect(controller.spend(ana, 'task-1')).rejects.toBeInstanceOf(ForbiddenException);
        await expect(controller.cost(ana, 'task-1')).rejects.toBeInstanceOf(ForbiddenException);
        expect(usage.getTotalSpendCentsForTask).not.toHaveBeenCalled();
    });

    it('looks for settled decisions with the rights of the reader', async () => {
        const { controller, service, conflicts } = make();

        await controller.decisionConflictsForTask(ana, 'task-1');

        expect(service.getReadable).toHaveBeenCalledWith('ana', 'task-1', scope);
        expect(conflicts.checkIntent).toHaveBeenCalledWith(
            expect.objectContaining({ workId: 'work-1', userId: 'ana' }),
        );
    });
});
