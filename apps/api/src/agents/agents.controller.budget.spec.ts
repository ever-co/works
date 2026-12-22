// Same short-circuit of the `@ever-works/agent/*` import chain as
// `agents.controller.runtime.spec.ts`; the two period helpers are pinned
// to fixed dates so the snapshot's window is checkable.
jest.mock('@ever-works/agent/agents', () => ({
    __esModule: true,
    AGENT_HEARTBEAT_TRIGGER: 'AGENT_HEARTBEAT_TRIGGER',
    AGENT_RUN_CANCELLER: 'AGENT_RUN_CANCELLER',
    AGENT_FILE_NAMES: ['SOUL.md', 'AGENTS.md', 'HEARTBEAT.md', 'TOOLS.md', 'agent.yml'],
    AgentScope: { TENANT: 'tenant', MISSION: 'mission', IDEA: 'idea', WORK: 'work' },
    AgentStatus: {
        DRAFT: 'draft',
        ACTIVE: 'active',
        PAUSED: 'paused',
        ERROR: 'error',
        ARCHIVED: 'archived',
    },
    AgentIdleBehavior: { PROPOSE: 'propose', SLEEP: 'sleep', SELF_IMPROVE: 'self-improve' },
    AgentAvatarMode: { INITIALS: 'initials', ICON: 'icon', IMAGE: 'image' },
    AGENT_PERMISSIONS_DEFAULT: {},
    AgentsService: jest.fn(),
    AgentFileService: jest.fn(),
    AgentExportService: jest.fn(),
    AgentScheduleDispatcherService: jest.fn(),
    AgentRunRepository: jest.fn(),
    AgentRunLogRepository: jest.fn(),
    RunDispatchGateService: jest.fn(),
    RunSteeringService: jest.fn(),
    SkillBindingRepository: jest.fn(),
    PluginUsageRepository: jest.fn(),
    getCurrentPeriodStart: jest.fn(() => new Date('2026-12-01T00:00:00.000Z')),
    getNextPeriodStart: jest.fn(() => new Date('2027-01-01T00:00:00.000Z')),
}));
jest.mock('@ever-works/agent/tasks-domain', () => ({
    __esModule: true,
    AGENT_TASK_EXECUTE_DISPATCHER: 'AGENT_TASK_EXECUTE_DISPATCHER',
    TasksService: jest.fn(),
}));
jest.mock('@ever-works/agent/activity-log', () => ({
    __esModule: true,
    ActivityActionType: {},
    ActivityStatus: { COMPLETED: 'completed' },
}));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { getCurrentPeriodStart } from '@ever-works/agent/agents';
import { AgentsController } from './agents.controller';
import { IntegrationHttpException } from '../auth/integration/integration-http.exception';

/**
 * The per-Agent spending cap: `PUT /api/agents/:id/budget` writes it and
 * `GET` reads it back with the period and spend the run precheck uses.
 * An Agent without a cap keeps the rolling 30-day readout it always had.
 */
describe('AgentsController — per-Agent budget cap', () => {
    const agentId = '00000000-0000-0000-0000-000000000001';
    const scope = {
        tenantId: '11111111-1111-4111-8111-111111111111',
        organizationId: '22222222-2222-4222-8222-222222222222',
    };
    const session = { userId: 'u1', authMethod: 'session' } as never;
    const owner = { id: agentId, userId: 'owner-1' };

    let service: {
        getBudget: jest.Mock;
        setBudgetCap: jest.Mock;
    };
    let pluginUsage: {
        getTotalSpendCentsForOwner: jest.Mock;
        getTotalSpendCentsForAgent: jest.Mock;
    };
    let controller: AgentsController;

    function monthlyCap(capCents: number) {
        return { agentId, capCents, intervalUnit: 'month', currency: 'usd', allowOverage: false };
    }

    beforeEach(() => {
        service = {
            getBudget: jest.fn().mockResolvedValue({ agent: owner, budget: null }),
            setBudgetCap: jest.fn().mockResolvedValue(null),
        };
        pluginUsage = {
            getTotalSpendCentsForOwner: jest.fn().mockResolvedValue(700),
            getTotalSpendCentsForAgent: jest.fn().mockResolvedValue(1250),
        };
        const noop = {} as never;
        controller = new AgentsController(
            service as never,
            noop,
            noop,
            noop,
            noop,
            noop,
            noop,
            pluginUsage as never,
            noop,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { getScope: () => scope } as never,
        );
    });

    describe('GET /:id/budget', () => {
        it('keeps the rolling 30-day readout when no cap is set', async () => {
            const result = await controller.getBudget(session, agentId);

            expect(service.getBudget).toHaveBeenCalledWith('u1', agentId, scope);
            expect(result.capCents).toBeNull();
            expect(result.intervalUnit).toBeNull();
            expect(result.currentSpendCents).toBe(700);
            expect(result.currency).toBe('USD');
            const days =
                (Date.parse(result.periodEnd) - Date.parse(result.periodStart)) / 86_400_000;
            expect(days).toBe(30);
            expect(pluginUsage.getTotalSpendCentsForAgent).not.toHaveBeenCalled();
        });

        it('returns the stored cap with the period and spend the run precheck uses', async () => {
            service.getBudget.mockResolvedValueOnce({ agent: owner, budget: monthlyCap(5000) });

            const result = await controller.getBudget(session, agentId);

            expect(result).toEqual({
                currentSpendCents: 1250,
                capCents: 5000,
                intervalUnit: 'month',
                periodStart: '2026-12-01T00:00:00.000Z',
                periodEnd: '2027-01-01T00:00:00.000Z',
                currency: 'USD',
            });
            expect(getCurrentPeriodStart).toHaveBeenCalledWith('month', expect.any(Date));
            expect(pluginUsage.getTotalSpendCentsForAgent).toHaveBeenCalledWith(
                'owner-1',
                agentId,
                new Date('2026-12-01T00:00:00.000Z'),
                new Date('2027-01-01T00:00:00.000Z'),
                'usd',
            );
        });

        it('reports an unlimited row, which runs never check, as no cap', async () => {
            service.getBudget.mockResolvedValueOnce({
                agent: owner,
                budget: { ...monthlyCap(5000), intervalUnit: 'unlimited' },
            });

            const result = await controller.getBudget(session, agentId);

            expect(result.capCents).toBeNull();
            expect(result.intervalUnit).toBeNull();
            expect(result.currentSpendCents).toBe(700);
        });

        it("answers 404 for someone else's Agent", async () => {
            service.getBudget.mockRejectedValueOnce(new NotFoundException('Agent not found.'));

            await expect(controller.getBudget(session, agentId)).rejects.toThrow(NotFoundException);
        });
    });

    describe('PUT /:id/budget', () => {
        it('saves the cap and answers the new snapshot', async () => {
            service.getBudget.mockResolvedValueOnce({ agent: owner, budget: monthlyCap(5000) });

            const result = await controller.setBudget(session, agentId, { capCents: 5000 }, {});

            expect(service.setBudgetCap).toHaveBeenCalledWith('u1', agentId, 5000, scope);
            expect(result.capCents).toBe(5000);
            expect(result.currentSpendCents).toBe(1250);
        });

        it('removes the cap with null and answers the readout without a cap', async () => {
            const result = await controller.setBudget(session, agentId, { capCents: null }, {});

            expect(service.setBudgetCap).toHaveBeenCalledWith('u1', agentId, null, scope);
            expect(result.capCents).toBeNull();
        });

        it("answers 404 for someone else's Agent", async () => {
            service.setBudgetCap.mockRejectedValueOnce(new NotFoundException('Agent not found.'));

            await expect(
                controller.setBudget(session, agentId, { capCents: 5000 }, {}),
            ).rejects.toThrow(NotFoundException);
        });

        it('refuses a fleet-run token before touching the cap', async () => {
            const runToken = { fleetRunCredential: { jobId: 'j1', organizationId: null } };

            await expect(
                controller.setBudget(session, agentId, { capCents: null }, runToken),
            ).rejects.toThrow(ForbiddenException);
            expect(service.setBudgetCap).not.toHaveBeenCalled();
        });

        it('refuses an integration key before touching the cap', async () => {
            const integration = {
                userId: 'u1',
                authMethod: 'integration',
                integration: { keyId: 'k1', actAsUserId: null },
            } as never;

            const refusal = await controller
                .setBudget(integration, agentId, { capCents: 900 }, {})
                .catch((error: unknown) => error);

            expect(refusal).toBeInstanceOf(IntegrationHttpException);
            expect((refusal as IntegrationHttpException).getStatus()).toBe(422);
            expect(service.setBudgetCap).not.toHaveBeenCalled();
        });
    });
});
