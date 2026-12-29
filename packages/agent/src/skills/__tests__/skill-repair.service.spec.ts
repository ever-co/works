import { NotFoundException } from '@nestjs/common';
import { skillRepairLabel, type SkillReadinessDetail } from '@ever-works/contracts';
import type { DistributedTaskLockService } from '../../cache/distributed-task-lock.service';
import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { SkillBindingRepository } from '../../database/repositories/skill-binding.repository';
import type { TaskRepository } from '../../database/repositories/task.repository';
import { AgentStatus } from '../../entities/agent.entity';
import type { SkillBinding } from '../../entities/skill-binding.entity';
import type { Skill } from '../../entities/skill.entity';
import { TaskStatus, type Task } from '../../entities/task.entity';
import type { TasksService } from '../../tasks-domain/tasks.service';
import type { SkillReadinessService } from '../skill-readiness.service';
import { SkillRepairService } from '../skill-repair.service';
import type { SkillsService } from '../skills.service';

const BEN = 'user-ben';
const SKILL_ID = 'skill-weekly-report';
const WREN = { id: 'agent-wren', name: 'Wren', status: AgentStatus.ACTIVE };
const SCOPE = { tenantId: 'tenant-1', organizationId: 'org-1' };

function detailOf(over: Partial<SkillReadinessDetail> = {}): SkillReadinessDetail {
    return {
        requirements: [
            { kind: 'credential', id: 'stripe_key', status: 'missing', reason: 'notSet' },
            { kind: 'connection', id: 'billing-api', status: 'missing', reason: 'notConnected' },
            { kind: 'tool', id: 'createTask', status: 'met' },
        ],
        boundTargetCount: 1,
        mutedBindingCount: 0,
        evaluatedForAgentIds: [],
        evaluatedAt: '2026-12-28T10:00:00.000Z',
        ...over,
    };
}

function bench(over: { readiness?: string; detail?: SkillReadinessDetail } = {}) {
    const skill = {
        id: SKILL_ID,
        userId: BEN,
        title: 'Weekly report',
        readiness: over.readiness ?? 'missing_requirements',
        readinessDetail: over.detail ?? detailOf(),
    } as Skill;
    const bindings: Array<Partial<SkillBinding>> = [];
    const tasks: Task[] = [];

    const service = {
        getOne: jest.fn(async (userId: string, id: string) => {
            if (userId !== BEN || id !== SKILL_ID) {
                throw new NotFoundException(`Skill ${id} not found.`);
            }
            return skill;
        }),
        createBinding: jest.fn(async (_userId: string, input: Partial<SkillBinding>) => {
            const binding = {
                id: `binding-${bindings.length + 1}`,
                injectIntoAgent: true,
                ...input,
            };
            bindings.push(binding);
            return binding;
        }),
        enable: jest.fn(async () => undefined),
    };
    const bindingRows = {
        findBySkillId: jest.fn(async () => bindings),
        unmuteBySkillAndUser: jest.fn(async () => {
            const muted = bindings.filter((binding) => !binding.injectIntoAgent);
            muted.forEach((binding) => (binding.injectIntoAgent = true));
            return muted.length;
        }),
    };
    const readiness = { refreshSkill: jest.fn(async () => undefined) };
    const agents = {
        findByIdAndUser: jest.fn(async (id: string, userId: string) => {
            if (id === WREN.id && userId === BEN) return WREN;
            return null;
        }),
        findManyByIdsForUser: jest.fn(async () => [WREN]),
    };
    const taskService = {
        create: jest.fn(async (_userId: string, input: Partial<Task>) => {
            const number = tasks.length + 1;
            const task = {
                ...input,
                id: `task-${number}`,
                slug: `T-${number}`,
                createdAt: new Date('2026-12-28T11:00:00.000Z'),
            } as Task;
            tasks.unshift(task);
            return task;
        }),
        addAssignee: jest.fn(async () => undefined),
        runTask: jest.fn(async () => ({ runId: 'run-1', dispatched: true, parked: false })),
        cancelWithRuns: jest.fn(async (_userId: string, id: string, _stopRuns: string) => {
            const task = tasks.find((candidate) => candidate.id === id);
            if (task) task.status = TaskStatus.CANCELLED;
        }),
    };
    const taskRows = {
        findOpenByLabelPrefix: jest.fn(async () =>
            tasks.filter((task) => task.status !== TaskStatus.CANCELLED),
        ),
    };
    const locks = {
        runExclusive: jest.fn(async (_key: string, work: () => Promise<Task>) => ({
            acquired: true,
            result: await work(),
        })),
    };
    const repairs = new SkillRepairService(
        service as unknown as SkillsService,
        bindingRows as unknown as SkillBindingRepository,
        readiness as unknown as SkillReadinessService,
        agents as unknown as AgentRepository,
        taskService as unknown as TasksService,
        taskRows as unknown as TaskRepository,
        locks as unknown as DistributedTaskLockService,
    );
    return { repairs, skill, bindings, tasks, service, readiness, taskService, taskRows, locks };
}

function askWren(repairs: SkillRepairService, restart?: boolean) {
    return repairs.repair(BEN, SKILL_ID, { action: 'delegate', agentId: WREN.id, restart }, SCOPE);
}

describe('repairing a Skill', () => {
    it('attaches it once, and names the binding when it is attached there already', async () => {
        const { repairs, service } = bench({ readiness: 'needs_setup' });
        const input = { action: 'attach', targetType: 'agent', targetId: WREN.id } as const;

        const outcome = await repairs.repair(BEN, SKILL_ID, input, SCOPE);

        expect(outcome.change).toEqual({ bindingId: 'binding-1' });
        await expect(repairs.repair(BEN, SKILL_ID, input, SCOPE)).rejects.toMatchObject({
            status: 409,
            response: { code: 'bindingExists', bindingId: 'binding-1', isMuted: false },
        });
        expect(service.createBinding).toHaveBeenCalledTimes(1);
    });

    it('switches every muted binding on and checks the Skill again', async () => {
        const { repairs, bindings, readiness } = bench({ readiness: 'needs_setup' });
        bindings.push({ id: 'a', injectIntoAgent: false }, { id: 'b', injectIntoAgent: false });

        const outcome = await repairs.repair(BEN, SKILL_ID, { action: 'unmute' }, SCOPE);

        expect(outcome.change).toEqual({ unmutedCount: 2, isStale: false });
        expect(readiness.refreshSkill).toHaveBeenCalledTimes(1);
    });

    it('switches it on through the switch of its page', async () => {
        const { repairs, service } = bench();

        await repairs.repair(BEN, SKILL_ID, { action: 'enable' }, SCOPE);

        expect(service.enable).toHaveBeenCalledWith(BEN, SKILL_ID, SCOPE);
    });

    it('says that a check which failed did not change the verdict', async () => {
        const { repairs, readiness } = bench();
        readiness.refreshSkill.mockRejectedValueOnce(new Error('database is busy'));

        const outcome = await repairs.repair(BEN, SKILL_ID, { action: 'recheck' }, SCOPE);

        expect(outcome.change).toEqual({ isStale: true });
    });

    it('answers "not found" for a Skill of somebody else, whatever is asked', async () => {
        const { repairs, taskService } = bench();

        const asked = repairs.repair('user-mia', SKILL_ID, {
            action: 'delegate',
            agentId: WREN.id,
        });

        await expect(asked).rejects.toBeInstanceOf(NotFoundException);
        expect(taskService.create).not.toHaveBeenCalled();
    });
});

describe('asking an Agent to repair a Skill', () => {
    it('opens one Task that lists what is missing and starts a run for it', async () => {
        const { repairs, tasks, taskService } = bench();

        const outcome = await askWren(repairs);

        expect(tasks).toHaveLength(1);
        const [task] = tasks;
        expect(task.title).toBe('Fix requirements for Skill: Weekly report');
        expect(task.labels).toEqual([skillRepairLabel(SKILL_ID)]);
        expect(task.description).toContain('Credential: `stripe_key` (not set)');
        expect(task.description).toContain('Connection: `billing-api` (not connected)');
        expect(task.description).not.toContain('createTask');
        expect(taskService.runTask).toHaveBeenCalledWith(BEN, task.id, { agentId: WREN.id }, SCOPE);
        expect(outcome.change).toEqual({ taskId: task.id, runId: 'run-1', runState: 'started' });
        expect(outcome.openRepair).toEqual({
            taskId: task.id,
            taskSlug: 'T-1',
            agentId: WREN.id,
            agentName: 'Wren',
            openedAt: '2026-12-28T11:00:00.000Z',
            openedById: BEN,
        });
    });

    it('cuts the title of the Task when the Skill has a very long one', async () => {
        const { repairs, skill, tasks } = bench();
        skill.title = 'r'.repeat(200);

        await askWren(repairs);

        expect(tasks[0].title).toHaveLength(200);
        expect(tasks[0].title.startsWith('Fix requirements for Skill: rrr')).toBe(true);
    });

    it('counts what did not fit only when it can be missing', async () => {
        const cut = { truncated: true, truncatedCount: 5 };
        const allMissing = bench({
            detail: detailOf({ ...cut, requirements: detailOf().requirements.slice(0, 2) }),
        });
        const restIsMet = bench({ detail: detailOf(cut) });

        await askWren(allMissing.repairs);
        await askWren(restIsMet.repairs);

        expect(allMissing.tasks[0].description).toContain('counts 5 more');
        expect(restIsMet.tasks[0].description).not.toContain('counts 5 more');
    });

    it('answers a second request with the Task that is open', async () => {
        const { repairs, tasks } = bench();
        await askWren(repairs);

        await expect(askWren(repairs)).rejects.toMatchObject({
            status: 409,
            response: {
                code: 'repairInProgress',
                taskId: 'task-1',
                agentName: 'Wren',
                openedById: BEN,
            },
        });
        expect(tasks).toHaveLength(1);
    });

    it('cancels the open Task when the person starts over', async () => {
        const { repairs, tasks, taskService } = bench();
        await askWren(repairs);

        const outcome = await askWren(repairs, true);

        expect(taskService.cancelWithRuns).toHaveBeenCalledWith(BEN, 'task-1', 'all', {}, SCOPE);
        expect(tasks.map((task) => task.status)).toEqual([TaskStatus.TODO, TaskStatus.CANCELLED]);
        expect(outcome.openRepair?.taskId).toBe('task-2');
    });

    it('opens nothing while another request is opening the Task', async () => {
        const { repairs, locks, tasks } = bench();
        locks.runExclusive.mockResolvedValueOnce({ acquired: false } as never);

        await expect(askWren(repairs)).rejects.toMatchObject({
            response: { code: 'repairInProgress' },
        });
        expect(tasks).toHaveLength(0);
    });

    it('keeps the Task open when its run can not start', async () => {
        const { repairs, taskService } = bench();
        taskService.runTask.mockRejectedValueOnce(new Error('no job runtime'));

        const outcome = await askWren(repairs);

        expect(outcome.change.runState).toBe('failed');
        expect(outcome.openRepair?.taskId).toBe('task-1');
    });

    it('refuses an Agent that is not the person’s', async () => {
        const { repairs, tasks } = bench();

        const asked = repairs.repair(BEN, SKILL_ID, {
            action: 'delegate',
            agentId: 'agent-of-mia',
        });

        await expect(asked).rejects.toBeInstanceOf(NotFoundException);
        expect(tasks).toHaveLength(0);
    });

    it.each(['ready', 'disabled'])('refuses a Skill that is %s', async (state) => {
        const { repairs, skill, tasks } = bench({ readiness: 'ready' });
        if (state === 'disabled') skill.disabledAt = new Date();

        await expect(askWren(repairs)).rejects.toMatchObject({
            status: 422,
            response: { code: 'nothingToRepair', cardState: state },
        });
        expect(tasks).toHaveLength(0);
    });
});

describe('the open repairs of a shelf', () => {
    it('are named per Skill, and a shelf that can not read them shows none', async () => {
        const { repairs, taskRows } = bench();
        await askWren(repairs);

        const open = await repairs.openRepairsOf(BEN, [SKILL_ID, 'skill-other'], SCOPE);
        expect([...open.keys()]).toEqual([SKILL_ID]);

        taskRows.findOpenByLabelPrefix.mockRejectedValueOnce(new Error('database is busy'));
        expect((await repairs.openRepairsOf(BEN, [SKILL_ID], SCOPE)).size).toBe(0);
    });
});
