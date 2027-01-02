import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AgentsService } from '../agents.service';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import type { AgentBudget } from '../../entities/agent-budget.entity';

/**
 * The per-Agent spending cap write (`PUT /api/agents/:id/budget`) and its
 * read. Same owner gate as the Agent's other settings (`requireOwned`:
 * someone else's Agent is a 404). `null` removes the row; a number keeps
 * the row's interval, currency and overage flag and is monthly in USD
 * when there was none.
 */

const SCOPE = { tenantId: 't1', organizationId: 'o1' };

function makeAgent(overrides: Partial<Agent> = {}): Agent {
    return {
        id: 'a1',
        userId: 'u1',
        tenantId: 't1',
        organizationId: 'o1',
        scope: AgentScope.TENANT,
        name: 'Researcher',
        slug: 'researcher',
        status: AgentStatus.ACTIVE,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...overrides,
    } as Agent;
}

function makeBudget(overrides: Partial<AgentBudget> = {}): AgentBudget {
    return {
        id: 'b1',
        agentId: 'a1',
        intervalUnit: 'month',
        intervalAnchor: null,
        capCents: 5000,
        currency: 'usd',
        allowOverage: false,
        tenantId: 't1',
        organizationId: 'o1',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...overrides,
    } as AgentBudget;
}

function makeService(agent: Agent | null, existing: AgentBudget | null = null) {
    const repo = {
        findByIdAndUser: jest.fn().mockResolvedValue(agent),
        resumeBudgetRefusedHeartbeat: jest.fn().mockResolvedValue(true),
    };
    const budgets = {
        findByAgentId: jest.fn().mockResolvedValue(existing),
        upsert: jest
            .fn()
            .mockImplementation((agentId: string, data: Partial<AgentBudget>) =>
                Promise.resolve(makeBudget({ ...existing, ...data, agentId })),
            ),
        deleteByAgentId: jest.fn().mockResolvedValue(undefined),
    };
    const memberships = {} as never;
    const service = new AgentsService(repo as never, memberships, budgets as never);
    return { service, repo, budgets };
}

describe('AgentsService.setBudgetCap', () => {
    it('stores a first cap as a monthly USD cap in the Agent tenant and organization', async () => {
        const { service, budgets } = makeService(makeAgent());

        const row = await service.setBudgetCap('u1', 'a1', 5000, SCOPE);

        expect(budgets.upsert).toHaveBeenCalledWith('a1', {
            capCents: 5000,
            intervalUnit: 'month',
            currency: 'usd',
            tenantId: 't1',
            organizationId: 'o1',
        });
        expect(row?.capCents).toBe(5000);
    });

    it('keeps the interval and currency of a row that already exists', async () => {
        const existing = makeBudget({ intervalUnit: 'week', currency: 'eur', allowOverage: true });
        const { service, budgets } = makeService(makeAgent(), existing);

        await service.setBudgetCap('u1', 'a1', 1200);

        expect(budgets.upsert).toHaveBeenCalledWith(
            'a1',
            expect.objectContaining({ capCents: 1200, intervalUnit: 'week', currency: 'eur' }),
        );
        const data = budgets.upsert.mock.calls[0][1];
        expect('allowOverage' in data).toBe(false);
    });

    it('turns an unlimited row, which runs never check, into a monthly cap', async () => {
        const { service, budgets } = makeService(
            makeAgent(),
            makeBudget({ intervalUnit: 'unlimited' }),
        );

        await service.setBudgetCap('u1', 'a1', 300);

        expect(budgets.upsert).toHaveBeenCalledWith(
            'a1',
            expect.objectContaining({ intervalUnit: 'month' }),
        );
    });

    it('accepts a cap of zero', async () => {
        const { service, budgets } = makeService(makeAgent());

        await service.setBudgetCap('u1', 'a1', 0);

        expect(budgets.upsert).toHaveBeenCalledWith('a1', expect.objectContaining({ capCents: 0 }));
    });

    it('removes the row when the cap is null', async () => {
        const { service, budgets } = makeService(makeAgent(), makeBudget());

        const row = await service.setBudgetCap('u1', 'a1', null);

        expect(row).toBeNull();
        expect(budgets.deleteByAgentId).toHaveBeenCalledWith('a1');
        expect(budgets.upsert).not.toHaveBeenCalled();
    });

    it.each([-1, 12.5, Number.NaN, 2_147_483_648])(
        'refuses %p before writing anything',
        async (capCents) => {
            const { service, budgets } = makeService(makeAgent());

            await expect(service.setBudgetCap('u1', 'a1', capCents)).rejects.toThrow(
                BadRequestException,
            );
            expect(budgets.upsert).not.toHaveBeenCalled();
        },
    );

    it("answers 404 for someone else's Agent and writes nothing", async () => {
        const { service, repo, budgets } = makeService(null);

        await expect(service.setBudgetCap('u2', 'a1', 5000, SCOPE)).rejects.toThrow(
            NotFoundException,
        );
        await expect(service.setBudgetCap('u2', 'a1', null, SCOPE)).rejects.toThrow(
            NotFoundException,
        );
        expect(repo.findByIdAndUser).toHaveBeenCalledWith('a1', 'u2', SCOPE);
        expect(budgets.upsert).not.toHaveBeenCalled();
        expect(budgets.deleteByAgentId).not.toHaveBeenCalled();
    });
});

describe('AgentsService.setBudgetCap on an Agent its budget refused', () => {
    const FIVE_MINUTES = '*/5 * * * *';

    // Measured from a time taken before the save: the slot can be a single
    // millisecond after the moment it was computed, so a clock read after the
    // save can already have passed it.
    function expectNextFiveMinuteSlot(slot: unknown, before: number): void {
        expect(slot).toBeInstanceOf(Date);
        const time = (slot as Date).getTime();
        expect(time).toBeGreaterThan(before);
        expect(time).toBeLessThanOrEqual(Date.now() + 6 * 60_000);
    }

    it('brings a scheduled Agent back to its next slot when the cap is raised', async () => {
        const { service, repo } = makeService(
            makeAgent({ heartbeatCadence: FIVE_MINUTES }),
            makeBudget(),
        );

        const before = Date.now();
        await service.setBudgetCap('u1', 'a1', 9000);

        expect(repo.resumeBudgetRefusedHeartbeat).toHaveBeenCalledTimes(1);
        const [agentId, slot] = repo.resumeBudgetRefusedHeartbeat.mock.calls[0];
        expect(agentId).toBe('a1');
        expectNextFiveMinuteSlot(slot, before);
    });

    it('brings it back when the cap is removed', async () => {
        const { service, repo } = makeService(
            makeAgent({ heartbeatCadence: FIVE_MINUTES }),
            makeBudget(),
        );

        const before = Date.now();
        await service.setBudgetCap('u1', 'a1', null);

        expect(repo.resumeBudgetRefusedHeartbeat).toHaveBeenCalledTimes(1);
        expectNextFiveMinuteSlot(repo.resumeBudgetRefusedHeartbeat.mock.calls[0][1], before);
    });

    it('moves nothing for an Agent without a schedule', async () => {
        const { service, repo } = makeService(
            makeAgent({ heartbeatCadence: 'manual' }),
            makeBudget(),
        );

        await service.setBudgetCap('u1', 'a1', 9000);

        expect(repo.resumeBudgetRefusedHeartbeat).not.toHaveBeenCalled();
    });

    it('keeps the saved cap when the Agent cannot be moved', async () => {
        const { service, repo } = makeService(
            makeAgent({ heartbeatCadence: FIVE_MINUTES }),
            makeBudget(),
        );
        repo.resumeBudgetRefusedHeartbeat.mockRejectedValue(new Error('database down'));

        const row = await service.setBudgetCap('u1', 'a1', 9000);

        expect(row?.capCents).toBe(9000);
    });

    it('moves nothing when the cap is refused', async () => {
        const { service, repo } = makeService(
            makeAgent({ heartbeatCadence: FIVE_MINUTES }),
            makeBudget(),
        );

        await expect(service.setBudgetCap('u1', 'a1', -1)).rejects.toThrow(BadRequestException);

        expect(repo.resumeBudgetRefusedHeartbeat).not.toHaveBeenCalled();
    });
});

describe('AgentsService.getBudget', () => {
    it('returns the Agent and its stored budget row', async () => {
        const existing = makeBudget({ capCents: 4200 });
        const { service } = makeService(makeAgent(), existing);

        const { agent, budget } = await service.getBudget('u1', 'a1', SCOPE);

        expect(agent.id).toBe('a1');
        expect(agent.userId).toBe('u1');
        expect(budget).toBe(existing);
    });

    it('returns a null budget when no cap was ever set', async () => {
        const { service } = makeService(makeAgent());

        const { budget } = await service.getBudget('u1', 'a1');

        expect(budget).toBeNull();
    });

    it("answers 404 for someone else's Agent", async () => {
        const { service, budgets } = makeService(null);

        await expect(service.getBudget('u2', 'a1')).rejects.toThrow(NotFoundException);
        expect(budgets.findByAgentId).not.toHaveBeenCalled();
    });
});
