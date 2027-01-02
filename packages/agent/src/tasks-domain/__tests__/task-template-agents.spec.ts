import { BadRequestException } from '@nestjs/common';
import { AgentScope, AgentStatus, type Agent } from '../../entities/agent.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { getReadyMadeAgent } from '../../agents/ready-made-agents';
import { suitedAgentOf } from '../task-template-agents';
import { TaskTemplatesService } from '../task-templates.service';

const PLANNER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

function agentOf(patch: Partial<Agent>): Agent {
    return {
        id: PLANNER_ID,
        name: 'Planner',
        status: AgentStatus.ACTIVE,
        scope: AgentScope.TENANT,
        templateSlug: 'starter-planner',
        ...patch,
    } as Agent;
}

function stepOf(position: number, patch: Record<string, unknown> = {}) {
    return {
        id: `step-${position}`,
        templateId: 'template-1',
        position,
        title: `Step ${position}`,
        agentId: null,
        agentTemplateSlug: 'starter-planner',
        requiresApproval: false,
        dependsOn: null,
        workId: null,
        ...patch,
    };
}

function makeService(steps: ReturnType<typeof stepOf>[], suited: Agent[] = [agentOf({})]) {
    const assigned: Array<{ taskId: string; assigneeId: string }> = [];
    let nextId = 0;
    const manager = {
        create: (entity: unknown, row: Record<string, unknown>) => ({ ...row, entity }),
        save: async (row: Record<string, unknown> & { entity: unknown }) => {
            const saved = { id: `task-${nextId++}`, ...row };
            if (row.entity === TaskAssignee) assigned.push(row as never);
            return saved;
        },
    };
    const template = { id: 'template-1', userId: 'user-1', name: 'Plan, build, review' };
    const templates = {
        findByUserId: jest.fn().mockResolvedValue([template]),
        findByIdAndUser: jest.fn().mockResolvedValue(template),
        findStepsByTemplateId: jest.fn().mockResolvedValue(steps),
        findStepsByTemplateIds: jest.fn().mockResolvedValue(new Map([['template-1', steps]])),
        withTransaction: async (work: (value: unknown) => unknown) => work(manager),
    };
    const agents = {
        findByIdAndUser: jest.fn().mockResolvedValue(null),
        findManyByIdsForUser: jest.fn().mockResolvedValue([]),
        findByUserAndTemplateSlugs: jest.fn().mockResolvedValue(suited),
    };
    const counter = { nextSlug: jest.fn().mockResolvedValue(1) };
    const service = new TaskTemplatesService(templates as never, counter as never, agents as never);
    return { service, agents, assigned, counter };
}

describe('the Agent of a workflow step', () => {
    it('puts the Agent made from the step’s ready-made one on the step', async () => {
        const { service, assigned } = makeService([stepOf(0)]);

        await service.instantiateTemplate('user-1', 'template-1', { title: 'Feature' });

        // task-0 is the parent, task-1 the step.
        expect(assigned).toEqual([
            expect.objectContaining({ taskId: 'task-1', assigneeId: PLANNER_ID }),
        ]);
    });

    it('leaves the step open when the person has no such Agent', async () => {
        const { service, assigned } = makeService([stepOf(0)], []);
        await service.instantiateTemplate('user-1', 'template-1', { title: 'Feature' });
        expect(assigned).toEqual([]);
    });

    it('takes the person’s choice first, and an empty choice as nobody', async () => {
        const { service, agents, assigned } = makeService([stepOf(0), stepOf(1), stepOf(2)]);
        const scope = { tenantId: 'tenant-1', organizationId: 'organization-1' };
        agents.findByIdAndUser.mockResolvedValue(agentOf({ id: OTHER_ID }));

        const agentsByStep = { '0': OTHER_ID, '1': null };
        const input = { title: 'Feature', agents: agentsByStep };
        await service.instantiateTemplate('user-1', 'template-1', input, scope);

        expect(agents.findByIdAndUser).toHaveBeenCalledWith(OTHER_ID, 'user-1', scope);
        expect(assigned.map((row) => row.assigneeId)).toEqual([OTHER_ID, PLANNER_ID]);
    });

    it.each([
        ['somebody else’s Agent', { '0': OTHER_ID }],
        ['an id that is none', { '0': 'planner' }],
        ['a step that does not exist', { '7': PLANNER_ID }],
    ])('refuses %s before anything is made', async (_case, choices) => {
        const { service, assigned, counter } = makeService([stepOf(0)]);
        const input = { title: 'Feature', agents: choices };

        const start = service.instantiateTemplate('user-1', 'template-1', input);

        await expect(start).rejects.toBeInstanceOf(BadRequestException);
        expect(counter.nextSlug).not.toHaveBeenCalled();
        expect(assigned).toEqual([]);
    });

    it('shows before the start who does what, and which Agent can be added', async () => {
        const steps = [
            stepOf(0),
            stepOf(1, { agentTemplateSlug: 'starter-librarian' }),
            stepOf(2, { agentTemplateSlug: null }),
        ];
        const { service } = makeService(steps);

        const [shown] = await service.listStepAgents('user-1');

        expect(shown.steps).toEqual([
            {
                position: 0,
                agent: { id: PLANNER_ID, name: 'Planner', status: AgentStatus.ACTIVE },
                readyMade: { slug: 'starter-planner', name: 'Planner' },
            },
            {
                position: 1,
                agent: null,
                readyMade: { slug: 'starter-librarian', name: 'Librarian' },
            },
            { position: 2, agent: null, readyMade: null },
        ]);
    });
});

describe('suitedAgentOf', () => {
    const place = { workId: 'work-1' };

    it('prefers the Agent of the step’s own Work, then the oldest one for everything', () => {
        const oldest = agentOf({ id: 'oldest' });
        const newer = agentOf({ id: 'newer' });
        const inWork = agentOf({ id: 'in-work', scope: AgentScope.WORK, workId: 'work-1' });
        const elsewhere = agentOf({ id: 'elsewhere', scope: AgentScope.WORK, workId: 'work-2' });
        const all = [elsewhere, oldest, newer, inWork];

        expect(suitedAgentOf(stepOf(0), all, place)?.id).toBe('in-work');
        expect(suitedAgentOf(stepOf(0, { workId: 'work-2' }), all, place)?.id).toBe('elsewhere');
        expect(suitedAgentOf(stepOf(0), all, {})?.id).toBe('oldest');
        expect(suitedAgentOf(stepOf(0), [elsewhere], place)).toBeNull();
    });

    it('takes a paused Agent only when there is no other', () => {
        const paused = agentOf({ id: 'paused', status: AgentStatus.PAUSED });
        const other = agentOf({ id: 'other' });
        expect(suitedAgentOf(stepOf(0), [paused, other], place)?.id).toBe('other');
        expect(suitedAgentOf(stepOf(0), [paused], place)?.id).toBe('paused');
    });
});

it('brings along every Agent the ready-made workflow names', async () => {
    const createWithSteps = jest.fn();
    const templates = {
        countByUserId: jest.fn().mockResolvedValue(0),
        createWithSteps,
        findByUserId: jest.fn().mockResolvedValue([]),
        findStepsByTemplateIds: jest.fn().mockResolvedValue(new Map()),
    };
    await new TaskTemplatesService(templates as never, {} as never).list('user-1');

    const steps: Array<{ agentTemplateSlug: string | null }> = createWithSteps.mock.calls[0][1];
    const slugs = steps.flatMap((step) => step.agentTemplateSlug ?? []);
    expect(slugs.length).toBeGreaterThan(0);
    expect(slugs.filter((slug) => !getReadyMadeAgent(slug))).toEqual([]);
});
