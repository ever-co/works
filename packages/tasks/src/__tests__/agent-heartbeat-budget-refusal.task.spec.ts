import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

/**
 * A scheduled heartbeat its budget refused took the next slot as usual, so a
 * capped Agent on a five-minute cadence recorded a refused run every five
 * minutes until its budget period ended. It now releases to the retry slot of
 * `nextHeartbeatAfterBudgetRefusal`, about an hour later; the rule itself is
 * covered in the agent package.
 */
const {
    taskMock,
    createApplicationContextMock,
    computeNextHeartbeatMock,
    nextHeartbeatAfterBudgetRefusalMock,
    StubInternalModule,
    AgentRepositoryToken,
    AgentRunRepositoryToken,
    AgentRunServiceToken,
    AgentScheduleDispatcherServiceToken,
} = vi.hoisted(() => {
    class StubInternalModule {}
    class AgentRepositoryToken {}
    class AgentRunRepositoryToken {}
    class AgentRunServiceToken {}
    class AgentScheduleDispatcherServiceToken {}
    return {
        taskMock: vi.fn(),
        createApplicationContextMock: vi.fn(),
        computeNextHeartbeatMock: vi.fn(),
        nextHeartbeatAfterBudgetRefusalMock: vi.fn(),
        StubInternalModule,
        AgentRepositoryToken,
        AgentRunRepositoryToken,
        AgentRunServiceToken,
        AgentScheduleDispatcherServiceToken,
    };
});

vi.mock('@trigger.dev/sdk', () => ({
    task: taskMock,
    schedules: { task: vi.fn() },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@nestjs/core', () => ({
    NestFactory: { createApplicationContext: createApplicationContextMock },
}));

vi.mock('@ever-works/agent/database', () => ({
    AgentRepository: AgentRepositoryToken,
    AgentRunRepository: AgentRunRepositoryToken,
}));

vi.mock('@ever-works/agent/agents', () => ({
    AgentRunService: AgentRunServiceToken,
    AgentScheduleDispatcherService: AgentScheduleDispatcherServiceToken,
    computeNextHeartbeat: computeNextHeartbeatMock,
    nextHeartbeatAfterBudgetRefusal: nextHeartbeatAfterBudgetRefusalMock,
    isScheduledCadence: (cadence: string | null) => Boolean(cadence) && cadence !== 'manual',
}));

vi.mock('../trigger/worker/modules/trigger-internal.module', () => ({
    TriggerInternalModule: StubInternalModule,
}));

vi.mock('../trigger/worker/trigger-logger', () => ({
    createTriggerLogger: vi.fn().mockReturnValue({ __kind: 'trigger-logger' }),
}));

type TaskConfig = {
    id: string;
    run: (payload: any, params?: any) => Promise<any>;
};

const OWNER = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const FIVE_MINUTES = '*/5 * * * *';
const SCHEDULED_FOR = '2026-12-22T10:00:00.000Z';
const NEXT_SLOT = new Date('2026-12-22T10:05:00.000Z');
const RETRY_SLOT = new Date('2026-12-22T11:00:00.000Z');
const PERIOD_END = new Date('2027-01-01T00:00:00.000Z');

function refusedByBudget(budgetCheck: unknown = { periodEnd: PERIOD_END }) {
    return { runId: RUN_ID, status: 'budget-blocked', budgetCheck };
}

describe('agentHeartbeatTask: a heartbeat its budget refused', () => {
    let agents: any;
    let runs: any;
    let runner: any;
    let registeredConfig: TaskConfig;

    beforeAll(async () => {
        vi.resetModules();
        await import('../tasks/trigger/agent-heartbeat.task');
        const lastCall = taskMock.mock.calls[taskMock.mock.calls.length - 1];
        registeredConfig = lastCall[0] as TaskConfig;
    });

    beforeEach(() => {
        vi.clearAllMocks();
        computeNextHeartbeatMock.mockReturnValue(NEXT_SLOT);
        nextHeartbeatAfterBudgetRefusalMock.mockReturnValue(RETRY_SLOT);

        agents = {
            findById: vi
                .fn()
                .mockResolvedValue({ id: AGENT_ID, userId: OWNER, heartbeatCadence: FIVE_MINUTES }),
            releaseAfterRun: vi.fn().mockResolvedValue(undefined),
            releaseAfterUncountedRun: vi.fn().mockResolvedValue(undefined),
            incrementErrorCount: vi.fn().mockResolvedValue({ paused: false }),
        };
        runs = {
            findById: vi.fn().mockResolvedValue({
                id: RUN_ID,
                agentId: AGENT_ID,
                status: 'queued',
                triggerKind: 'heartbeat',
            }),
            findInFlightForAgent: vi.fn().mockResolvedValue(null),
            createQueued: vi.fn(),
            markStarted: vi.fn().mockResolvedValue(true),
            markCompleted: vi.fn().mockResolvedValue(undefined),
            markFailed: vi.fn().mockResolvedValue(undefined),
        };
        runner = { execute: vi.fn().mockResolvedValue(refusedByBudget()) };

        createApplicationContextMock.mockResolvedValue({
            useLogger: vi.fn(),
            get: vi.fn().mockImplementation((token: unknown) => {
                if (token === AgentRepositoryToken) return agents;
                if (token === AgentRunRepositoryToken) return runs;
                if (token === AgentRunServiceToken) return runner;
                if (token === AgentScheduleDispatcherServiceToken) {
                    return { pauseForUnschedulableCadence: vi.fn().mockResolvedValue(true) };
                }
                throw new Error(`Unexpected DI token: ${String(token)}`);
            }),
            close: vi.fn().mockResolvedValue(undefined),
        });
    });

    const payload = {
        agentId: AGENT_ID,
        userId: OWNER,
        runId: RUN_ID,
        scheduledFor: SCHEDULED_FOR,
    };
    const params = { ctx: { run: { id: 'run_abc' } } };

    it('releases a refused scheduled heartbeat to the retry slot, keeping the count', async () => {
        const result = await registeredConfig.run(payload, params);

        expect(nextHeartbeatAfterBudgetRefusalMock).toHaveBeenCalledWith(
            FIVE_MINUTES,
            new Date(SCHEDULED_FOR),
            PERIOD_END,
        );
        expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(
            AGENT_ID,
            RETRY_SLOT,
            'budget-blocked',
        );
        expect(agents.incrementErrorCount).not.toHaveBeenCalled();
        expect(result.nextHeartbeatAt).toBe(RETRY_SLOT.toISOString());
    });

    it('keeps the next slot for a "Run now" its budget refused', async () => {
        runs.findById.mockResolvedValueOnce({
            id: RUN_ID,
            agentId: AGENT_ID,
            status: 'queued',
            triggerKind: 'manual',
        });

        await registeredConfig.run(payload, params);

        expect(nextHeartbeatAfterBudgetRefusalMock).not.toHaveBeenCalled();
        expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(
            AGENT_ID,
            NEXT_SLOT,
            'budget-blocked',
        );
    });

    it.each(['dispatched', 'interrupted', 'dispatch-failed'])(
        'keeps the next slot for a %s heartbeat',
        async (status) => {
            runner.execute.mockResolvedValueOnce({ runId: RUN_ID, status });

            await registeredConfig.run(payload, params);

            expect(nextHeartbeatAfterBudgetRefusalMock).not.toHaveBeenCalled();
            const released = [
                ...agents.releaseAfterRun.mock.calls,
                ...agents.releaseAfterUncountedRun.mock.calls,
                ...agents.incrementErrorCount.mock.calls,
            ];
            expect(released).toHaveLength(1);
            expect(released[0][1]).toBe(NEXT_SLOT);
        },
    );

    it('counts the hour from now when the payload has no usable slot', async () => {
        const before = Date.now();

        await registeredConfig.run({ ...payload, scheduledFor: 'not a date' }, params);

        const refusedSlot = nextHeartbeatAfterBudgetRefusalMock.mock.calls[0][1] as Date;
        expect(refusedSlot.getTime()).toBeGreaterThanOrEqual(before);
        expect(refusedSlot.getTime()).toBeLessThanOrEqual(Date.now());
    });

    it('waits the hour without a period end when the refusal carries none', async () => {
        runner.execute.mockResolvedValueOnce({ runId: RUN_ID, status: 'budget-blocked' });

        await registeredConfig.run(payload, params);

        expect(nextHeartbeatAfterBudgetRefusalMock).toHaveBeenCalledWith(
            FIVE_MINUTES,
            new Date(SCHEDULED_FOR),
            null,
        );
    });
});
