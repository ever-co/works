jest.mock('@ever-works/agent/tasks-domain', () => ({
    TasksService: class {},
    TaskChatService: class {},
    TaskReviewRejectionService: class {},
    TaskWorkspaceService: class {},
    TaskPrStatusService: class {},
    TaskStatus: {},
    TaskPriority: {},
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

import { TasksController } from './tasks.controller';

describe('TasksController.listChat', () => {
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const auth = { userId } as never;
    const taskId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const scope = { tenantId: null, organizationId: null };
    const messages = [{ id: 'm62' }, { id: 'm63' }];

    function build() {
        const chat = {
            list: jest.fn().mockResolvedValue(messages),
            listNewest: jest.fn().mockResolvedValue({ messages, total: 63 }),
        };
        const none = {} as never;
        const controller = Object.assign(
            new TasksController(none, none, none, none, none, none, none, none, none, {
                getScope: () => scope,
            } as never),
            { chat },
        );
        return { controller, chat };
    }

    it('answers with the newest messages and how many there are', async () => {
        const { controller, chat } = build();

        const answer = await controller.listChat(auth, taskId, '2', undefined, 'true');

        expect(chat.listNewest).toHaveBeenCalledWith(userId, taskId, 2, scope);
        expect(answer).toEqual({ data: messages, meta: { total: 63 } });
    });

    it('pages from the start as before without the parameter', async () => {
        const { controller, chat } = build();

        const answer = await controller.listChat(auth, taskId, '2', '4');

        expect(chat.list).toHaveBeenCalledWith(userId, taskId, { limit: 2, offset: 4 }, scope);
        expect(chat.listNewest).not.toHaveBeenCalled();
        expect(answer).toEqual({ data: messages });
    });
});
