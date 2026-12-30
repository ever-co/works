// The barrels are stubbed as in `tasks.controller.delivery-list.spec.ts`: their runtime graphs do
// not load under this app's jest mapping, and every dependency is a stub here.
jest.mock('@ever-works/agent/tasks-domain', () => ({
    TasksService: class {},
    TaskChatService: class {},
    TaskWorkspaceService: class {},
    TaskPrStatusService: class {},
    TaskDeliveryService: class {},
    TaskStatus: { TODO: 'todo' },
    TaskPriority: {},
    RUN_BATCH_MAX_TASKS: 20,
}));
jest.mock('@ever-works/agent/database', () => ({
    PluginUsageRepository: class {},
    AgentRepository: class {},
}));
jest.mock('@ever-works/agent/services', () => ({ DecisionConflictService: class {} }));

import 'reflect-metadata';
import { TasksController } from './tasks.controller';

describe('TasksController: list of the Tasks an Agent takes part in', () => {
    const auth = { userId: 'user-1', authMethod: 'session' } as never;
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1' };
    const AGENT = '33333333-3333-4333-8333-333333333333';

    function make() {
        const list = jest.fn().mockResolvedValue({ rows: [], total: 0 });
        const controller = Object.assign(Object.create(TasksController.prototype), {
            service: { list },
            scopeContext: { getScope: () => scope },
        }) as TasksController;
        return { controller, list };
    }

    it("narrows the caller's own list to that Agent", async () => {
        const { controller, list } = make();
        const omitted = Array.from({ length: 20 }, () => undefined);

        await controller.list(auth, ...(omitted as []), AGENT);

        const [userId, filter, , listScope] = list.mock.calls[0];
        expect(userId).toBe('user-1');
        expect(filter).toMatchObject({ involvedAgentId: AGENT, limit: 50, offset: 0 });
        expect(listScope).toBe(scope);
    });

    it('sends no such filter when none is asked for', async () => {
        const { controller, list } = make();

        await controller.list(auth);

        expect(list.mock.calls[0][1]).not.toHaveProperty('involvedAgentId');
    });
});
