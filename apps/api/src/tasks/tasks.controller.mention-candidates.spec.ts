jest.mock('@ever-works/agent/tasks-domain', () => ({
    TasksService: class {},
    TaskChatService: class {},
    TaskReviewRejectionService: class {},
    TaskWorkspaceService: class {},
    TaskPrStatusService: class {},
    TaskBoardService: class {},
    TaskMentionPeopleService: class {},
    TaskStatus: {},
    TaskPriority: {},
    RUN_BATCH_MAX_TASKS: 20,
}));
jest.mock('@ever-works/agent/database', () => ({
    PluginUsageRepository: class {},
    AgentRepository: class {},
    ownershipScopeOf: () => ({ tenantId: null, organizationId: null }),
    ownershipRelationScopeOf: () => undefined,
}));
jest.mock('@ever-works/agent/services', () => ({ DecisionConflictService: class {} }));
jest.mock('@ever-works/agent/activity-log', () => ({ ActivityLogService: class {} }));
jest.mock('@ever-works/agent/agents', () => ({ AgentEscalationService: class {} }));

import { NotFoundException } from '@nestjs/common';
import { TasksController } from './tasks.controller';

/** Whom the picker of a Task's chat offers: people for everyone, Agents for the owner only. */
const TASK_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OWNER = 'u-owner';
const scope = { tenantId: 't-1', organizationId: 'o-1' };
const task = { id: TASK_ID, userId: OWNER };
const writer = { id: 'a-1', slug: 'writer', name: 'Writer', status: 'active' };
const found = [{ type: 'user', id: 'u-paul', slug: 'paul', name: 'Paul', status: null }];

function build(getReadable: jest.Mock = jest.fn().mockResolvedValue(task)) {
    const people = { candidates: jest.fn().mockResolvedValue(found) };
    const none = {} as never;
    const controller = new TasksController(
        { getReadable } as never,
        none,
        none,
        { findByUserIdScoped: jest.fn().mockResolvedValue({ rows: [writer] }) } as never,
        none,
        none,
        none,
        none,
        none,
        { getScope: () => scope } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        people as never,
    );
    const candidatesFor = (userId: string, q?: string) =>
        controller.listMentionCandidates({ userId } as never, TASK_ID, { q });
    return { candidatesFor, people, getReadable };
}

describe('GET /api/tasks/:id/mention-candidates', () => {
    it("offers the owner people and their own Agents, for the text typed after the '@'", async () => {
        const { candidatesFor, people, getReadable } = build();

        await expect(candidatesFor(OWNER, 'pa')).resolves.toEqual({ candidates: found });

        expect(getReadable).toHaveBeenCalledWith(OWNER, TASK_ID, scope);
        expect(people.candidates).toHaveBeenCalledWith(task, OWNER, 'pa', [writer]);
    });

    it('offers another reader no Agent, since their mention starts none', async () => {
        const { candidatesFor, people } = build();

        await candidatesFor('u-reader');

        expect(people.candidates).toHaveBeenCalledWith(task, 'u-reader', '', []);
    });

    it('answers 404 to anyone who may not read the Task, before looking anybody up', async () => {
        const refused = jest.fn().mockRejectedValue(new NotFoundException());
        const { candidatesFor, people } = build(refused);

        await expect(candidatesFor('u-outsider')).rejects.toBeInstanceOf(NotFoundException);
        expect(people.candidates).not.toHaveBeenCalled();
    });
});
