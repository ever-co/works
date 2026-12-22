import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

/**
 * With retries on, a second attempt of a heartbeat can find its run row
 * already finished by the first one. A failed row, refused by its budget or
 * not, went through the release a completed run takes, which sets the
 * failure count to zero: an Agent its failures had stopped went from three
 * failures back to none. The count is now kept for a failed row.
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
const NEXT_SLOT = new Date('2026-12-22T10:05:00.000Z');

describe('agentHeartbeatTask: a second attempt that finds its run finished', () => {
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

        agents = {
            findById: vi.fn().mockResolvedValue({
                id: AGENT_ID,
                userId: OWNER,
                heartbeatCadence: '*/5 * * * *',
            }),
            releaseAfterRun: vi.fn().mockResolvedValue(undefined),
            releaseAfterUncountedRun: vi.fn().mockResolvedValue(undefined),
            incrementErrorCount: vi.fn().mockResolvedValue({ paused: false }),
        };
        runs = {
            findById: vi.fn(),
            hasLaterClaimInFlight: vi.fn().mockResolvedValue(false),
            findInFlightForAgent: vi.fn().mockResolvedValue(null),
            createQueued: vi.fn(),
            markStarted: vi.fn().mockResolvedValue(true),
            markCompleted: vi.fn().mockResolvedValue(undefined),
            markFailed: vi.fn().mockResolvedValue(undefined),
        };
        runner = { execute: vi.fn() };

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
        scheduledFor: '2026-12-22T10:00:00.000Z',
    };
    const params = { ctx: { run: { id: 'run_abc' } } };

    function finishedRow(status: string, errorMessage: string | null = null) {
        return { id: RUN_ID, agentId: AGENT_ID, status, errorMessage };
    }

    it('keeps the failure count of a failed run', async () => {
        runs.findById.mockResolvedValue(finishedRow('failed', 'dispatch-failed: provider down'));

        const result = await registeredConfig.run(payload, params);

        expect(runner.execute).not.toHaveBeenCalled();
        expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'failed');
        expect(agents.releaseAfterRun).not.toHaveBeenCalled();
        expect(result).toMatchObject({ status: 'skipped', reason: 'run-failed' });
    });

    it('keeps the failure count of a run its budget refused', async () => {
        runs.findById.mockResolvedValue(finishedRow('failed', 'Budget exceeded'));

        await registeredConfig.run(payload, params);

        expect(agents.releaseAfterUncountedRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'failed');
        expect(agents.releaseAfterRun).not.toHaveBeenCalled();
    });

    it('still clears the count after a completed run', async () => {
        runs.findById.mockResolvedValue(finishedRow('completed'));

        await registeredConfig.run(payload, params);

        expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'completed');
        expect(agents.releaseAfterUncountedRun).not.toHaveBeenCalled();
    });

    it('releases nothing when a later claim already holds the Agent', async () => {
        runs.findById.mockResolvedValue(finishedRow('failed', 'dispatch-failed: provider down'));
        runs.hasLaterClaimInFlight.mockResolvedValue(true);

        const result = await registeredConfig.run(payload, params);

        expect(runs.hasLaterClaimInFlight).toHaveBeenCalledWith(RUN_ID);
        expect(result).toEqual(
            expect.objectContaining({ status: 'skipped', reason: 'run-failed' }),
        );
        expect(agents.releaseAfterUncountedRun).not.toHaveBeenCalled();
        expect(agents.releaseAfterRun).not.toHaveBeenCalled();
    });
});
