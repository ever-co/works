import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

/**
 * A schedule saved while the Agent is running reaches the row without a
 * slot, because only an active Agent gets one when its cadence is saved. The
 * worker released the Agent with a slot computed from the cadence it read
 * when the run started: "Run now" on a manual Agent, then "every day at 9"
 * saved during the run, and the Agent ended with no next heartbeat, shown as
 * scheduled and never run. The release now reads the cadence again.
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
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const DAILY = '0 9 * * *';
const DAILY_SLOT = new Date('2026-12-23T09:00:00.000Z');

function agentWith(cadence: string) {
    return { id: AGENT_ID, userId: OWNER, heartbeatCadence: cadence };
}

describe('agentHeartbeatTask: a cadence saved while the Agent runs', () => {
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
        computeNextHeartbeatMock.mockImplementation((cadence: string | null) => {
            if (cadence === DAILY) return DAILY_SLOT;
            return null;
        });

        agents = {
            findById: vi.fn(),
            releaseAfterRun: vi.fn().mockResolvedValue(undefined),
            releaseAfterUncountedRun: vi.fn().mockResolvedValue(undefined),
            incrementErrorCount: vi.fn().mockResolvedValue({ paused: false }),
        };
        runs = {
            findById: vi
                .fn()
                .mockResolvedValue({ id: RUN_ID, agentId: AGENT_ID, status: 'queued' }),
            findInFlightForAgent: vi.fn().mockResolvedValue(null),
            createQueued: vi.fn(),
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
        runId: RUN_ID,
        scheduledFor: '2026-12-22T09:00:00Z',
    };
    const params = { ctx: { run: { id: 'run_abc' } } };

    function expectReleasedWith(status: string, slot: Date | null): void {
        if (status === 'dispatched') {
            expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, slot, 'completed');
            return;
        }
        if (status === 'cancelled') {
            expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, slot, 'cancelled');
            return;
        }
        if (status === 'budget-blocked') {
            expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(
                AGENT_ID,
                slot,
                'budget-blocked',
            );
            return;
        }
        expect(agents.incrementErrorCount).toHaveBeenCalledWith(AGENT_ID, slot);
    }

    const RESULTS = ['dispatched', 'cancelled', 'budget-blocked', 'dispatch-failed'];

    it.each(RESULTS)(
        'schedules a manual Agent that got a daily cadence during a %s run',
        async (status) => {
            agents.findById
                .mockResolvedValueOnce(agentWith('manual'))
                .mockResolvedValueOnce(agentWith(DAILY));
            runner.execute.mockResolvedValueOnce({ status });

            await registeredConfig.run(payload, params);

            expectReleasedWith(status, DAILY_SLOT);
        },
    );

    it.each(RESULTS)(
        'clears the slot of an Agent set to manual during a %s run, without stopping it',
        async (status) => {
            agents.findById
                .mockResolvedValueOnce(agentWith(DAILY))
                .mockResolvedValueOnce(agentWith('manual'));
            runner.execute.mockResolvedValueOnce({ status });

            await registeredConfig.run(payload, params);

            expectReleasedWith(status, null);
            expect(dispatcher.pauseForUnschedulableCadence).not.toHaveBeenCalled();
        },
    );

    it.each(RESULTS)(
        'uses the cadence from the start when the Agent cannot be read again after a %s run',
        async (status) => {
            agents.findById
                .mockResolvedValueOnce(agentWith(DAILY))
                .mockRejectedValueOnce(new Error('API unavailable'));
            runner.execute.mockResolvedValueOnce({ status });

            await registeredConfig.run(payload, params);

            expectReleasedWith(status, DAILY_SLOT);
        },
    );

    it('reads the cadence again for a run cancelled before the worker started', async () => {
        runs.findById.mockResolvedValueOnce({ id: RUN_ID, agentId: AGENT_ID, status: 'cancelled' });
        agents.findById
            .mockResolvedValueOnce(agentWith('manual'))
            .mockResolvedValueOnce(agentWith(DAILY));

        await registeredConfig.run(payload, params);

        expect(runner.execute).not.toHaveBeenCalled();
        expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, DAILY_SLOT, 'cancelled');
    });
});
