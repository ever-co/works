import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

/**
 * Heartbeat results that are neither a success nor a failure of the Agent.
 *
 * A run its spending cap refused never started. Counted as a failure, three
 * of them stopped the Agent in `error` with no next heartbeat, although its
 * Budgets tab promises runs come back when the next period begins. Such a
 * run now releases the Agent to its next slot and leaves the failure count
 * alone; a real failure still counts.
 */
const {
    taskMock,
    createApplicationContextMock,
    computeNextHeartbeatMock,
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
const HOURLY = '0 * * * *';
const NEXT_SLOT = new Date('2026-12-21T10:00:00.000Z');

describe('agentHeartbeatTask: results that do not count as a failure', () => {
    let agents: any;
    let runs: any;
    let runner: any;
    let dispatcher: any;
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

        agents = {
            findById: vi
                .fn()
                .mockResolvedValue({ id: AGENT_ID, userId: OWNER, heartbeatCadence: HOURLY }),
            releaseAfterRun: vi.fn().mockResolvedValue(undefined),
            releaseAfterUncountedRun: vi.fn().mockResolvedValue(undefined),
            incrementErrorCount: vi.fn().mockResolvedValue({ paused: false }),
        };
        runs = {
            findById: vi.fn().mockResolvedValue(null),
            findInFlightForAgent: vi.fn().mockResolvedValue(null),
            createQueued: vi.fn().mockResolvedValue({ id: 'run-1', status: 'queued' }),
            markStarted: vi.fn().mockResolvedValue(true),
            markCompleted: vi.fn().mockResolvedValue(undefined),
            markFailed: vi.fn().mockResolvedValue(undefined),
        };
        runner = { execute: vi.fn().mockResolvedValue({ status: 'dispatched' }) };
        dispatcher = { pauseForUnschedulableCadence: vi.fn().mockResolvedValue(true) };

        createApplicationContextMock.mockResolvedValue({
            useLogger: vi.fn(),
            get: vi.fn().mockImplementation((token: unknown) => {
                if (token === AgentRepositoryToken) return agents;
                if (token === AgentRunRepositoryToken) return runs;
                if (token === AgentRunServiceToken) return runner;
                if (token === AgentScheduleDispatcherServiceToken) return dispatcher;
                throw new Error(`Unexpected DI token: ${String(token)}`);
            }),
            close: vi.fn().mockResolvedValue(undefined),
        });
    });

    const payload = {
        agentId: AGENT_ID,
        userId: OWNER,
        scheduledFor: '2026-12-21T09:00:00Z',
    };
    const params = { ctx: { run: { id: 'run_abc' } } };

    it('releases a capped Agent to its next slot without counting a failure', async () => {
        runner.execute.mockResolvedValueOnce({ status: 'budget-blocked' });

        const result = await registeredConfig.run(payload, params);

        expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(
            AGENT_ID,
            NEXT_SLOT,
            'budget-blocked',
        );
        expect(agents.incrementErrorCount).not.toHaveBeenCalled();
        expect(agents.releaseAfterRun).not.toHaveBeenCalled();
        expect(result.status).toBe('budget-blocked');
        expect(result.nextHeartbeatAt).toBe(NEXT_SLOT.toISOString());
    });

    it('releases an Agent a person interrupted without counting a failure', async () => {
        runner.execute.mockResolvedValueOnce({ status: 'interrupted' });

        const result = await registeredConfig.run(payload, params);

        expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(
            AGENT_ID,
            NEXT_SLOT,
            'interrupted',
        );
        expect(agents.incrementErrorCount).not.toHaveBeenCalled();
        expect(result.status).toBe('interrupted');
    });

    it.each(['dispatch-failed', 'agent-not-found'])(
        'still counts a %s run as a failure',
        async (status) => {
            runner.execute.mockResolvedValueOnce({ status });

            await registeredConfig.run(payload, params);

            expect(agents.incrementErrorCount).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT);
            expect(agents.releaseAfterUncountedRun).not.toHaveBeenCalled();
        },
    );
});
