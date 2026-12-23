import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';

/**
 * A heartbeat the dispatcher's stuck sweep gave up on can still reach its
 * end after a later heartbeat or "Run now" claimed the Agent again. Its
 * worker released the Agent anyway, which ended the later claim early: the
 * Agent read `active` while the later run worked, and its next slot started
 * another run beside it. The worker now leaves the Agent to the later claim,
 * and still ends its own run row.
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
    onFailure: (params: { payload: any; error: unknown }) => Promise<void>;
};

const OWNER = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const HOURLY = '0 * * * *';
const NEXT_SLOT = new Date('2026-12-22T11:00:00.000Z');

describe('agentHeartbeatTask: a run whose Agent was claimed again', () => {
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
            findById: vi
                .fn()
                .mockResolvedValue({ id: RUN_ID, agentId: AGENT_ID, status: 'running' }),
            findInFlightForAgent: vi.fn().mockResolvedValue(null),
            createQueued: vi.fn(),
            markStarted: vi.fn().mockResolvedValue(true),
            markCompleted: vi.fn().mockResolvedValue(undefined),
            markFailed: vi.fn().mockResolvedValue(undefined),
            hasLaterClaim: vi.fn().mockResolvedValue(false),
            hasLaterClaimInFlight: vi.fn().mockResolvedValue(true),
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

    function expectAgentLeftAlone(): void {
        expect(agents.releaseAfterRun).not.toHaveBeenCalled();
        expect(agents.releaseAfterUncountedRun).not.toHaveBeenCalled();
        expect(agents.incrementErrorCount).not.toHaveBeenCalled();
        expect(dispatcher.pauseForUnschedulableCadence).not.toHaveBeenCalled();
    }

    it.each(['dispatched', 'dispatch-failed', 'budget-blocked', 'cancelled'])(
        'leaves the Agent to a claim made during the run when a %s run ends',
        async (status) => {
            runner.execute.mockResolvedValueOnce({ status });

            await registeredConfig.run(payload, params);

            expect(runner.execute).toHaveBeenCalledTimes(1);
            expect(runs.hasLaterClaimInFlight).toHaveBeenCalledWith(RUN_ID);
            expectAgentLeftAlone();
        },
    );

    it('does not stop the Agent for its lost schedule while the later claim holds it', async () => {
        computeNextHeartbeatMock.mockReturnValue(null);

        await registeredConfig.run(payload, params);

        expectAgentLeftAlone();
    });

    it.each(['cancelled', 'failed'])(
        'leaves the Agent to the later claim when a %s run reaches its worker',
        async (status) => {
            runs.findById.mockResolvedValueOnce({ id: RUN_ID, agentId: AGENT_ID, status });

            const result = await registeredConfig.run(payload, params);

            expect(result.status).toBe('skipped');
            expect(runner.execute).not.toHaveBeenCalled();
            expectAgentLeftAlone();
        },
    );

    it('still releases the Agent when no later claim holds it', async () => {
        runs.hasLaterClaimInFlight.mockResolvedValue(false);

        await registeredConfig.run(payload, params);

        expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'completed');
    });

    it('releases the Agent as before when the API cannot answer, and says so', async () => {
        const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        runs.hasLaterClaimInFlight.mockRejectedValue(new Error('Unknown remote method'));

        await registeredConfig.run(payload, params);

        expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'completed');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(RUN_ID));
        warn.mockRestore();
    });

    it('ends its own run but counts nothing when the failed worker gave up after a later claim', async () => {
        runs.hasLaterClaimInFlight.mockResolvedValueOnce(true);

        await registeredConfig.onFailure({ payload, error: new Error('worker lost') });

        expect(runs.markFailed).toHaveBeenCalledWith(RUN_ID, 'worker lost');
        expectAgentLeftAlone();
    });

    it('still counts the failure when no later claim holds the Agent', async () => {
        runs.hasLaterClaimInFlight.mockResolvedValueOnce(false);

        await registeredConfig.onFailure({ payload, error: new Error('worker lost') });

        expect(agents.incrementErrorCount).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT);
        expect(runs.markFailed).toHaveBeenCalledWith(RUN_ID, 'worker lost');
    });

    it('marks its run failed before it releases the Agent, so a resume in between finds the run over', async () => {
        runs.hasLaterClaimInFlight.mockResolvedValueOnce(false);
        const run = { status: 'running' };
        runs.markFailed.mockImplementationOnce(async () => {
            run.status = 'failed';
        });
        let runStatusAtRelease = '';
        agents.incrementErrorCount.mockImplementationOnce(async () => {
            runStatusAtRelease = run.status;
            return { paused: false };
        });

        await registeredConfig.onFailure({ payload, error: new Error('worker lost') });

        expect(runStatusAtRelease).toBe('failed');
    });

    it('still releases the Agent and counts the failure when its run cannot be marked failed', async () => {
        runs.hasLaterClaimInFlight.mockResolvedValueOnce(false);
        runs.markFailed.mockRejectedValueOnce(new Error('write refused'));

        await registeredConfig.onFailure({ payload, error: new Error('worker lost') });

        expect(agents.incrementErrorCount).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT);
    });

    describe('a run that starts after a later claim', () => {
        it.each([
            ['still queued or running', true],
            ['already finished', false],
        ])(
            'ends its own run without calling a model when the later claim is %s',
            async (_label, inFlight) => {
                runs.findById.mockResolvedValueOnce({
                    id: RUN_ID,
                    agentId: AGENT_ID,
                    status: 'queued',
                });
                runs.hasLaterClaim.mockResolvedValue(true);
                runs.hasLaterClaimInFlight.mockResolvedValue(inFlight);

                const result = await registeredConfig.run(payload, params);

                expect(runs.hasLaterClaim).toHaveBeenCalledWith(RUN_ID);
                expect(runner.execute).not.toHaveBeenCalled();
                expect(runs.markStarted).not.toHaveBeenCalled();
                expect(runs.markFailed).toHaveBeenCalledWith(
                    RUN_ID,
                    expect.stringContaining('a later heartbeat or "Run now" of this Agent'),
                );
                expect(result).toEqual(
                    expect.objectContaining({ status: 'skipped', reason: 'later-claim' }),
                );
                expectAgentLeftAlone();
            },
        );

        it('still executes a first start when no later claim exists', async () => {
            runs.findById.mockResolvedValueOnce({
                id: RUN_ID,
                agentId: AGENT_ID,
                status: 'queued',
            });
            runs.hasLaterClaimInFlight.mockResolvedValue(false);

            await registeredConfig.run(payload, params);

            expect(runs.markStarted).toHaveBeenCalledWith(RUN_ID, 'run_abc');
            expect(runner.execute).toHaveBeenCalledTimes(1);
            expect(runs.markFailed).not.toHaveBeenCalled();
            expect(runs.hasLaterClaim).toHaveBeenCalledTimes(1);
            expect(runs.hasLaterClaimInFlight).toHaveBeenCalledTimes(1);
            expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'completed');
        });

        it('still executes a retry of the same run, which is never later than itself', async () => {
            runs.hasLaterClaimInFlight.mockResolvedValue(false);

            await registeredConfig.run(payload, params);

            expect(runs.hasLaterClaim).toHaveBeenCalledWith(RUN_ID);
            expect(runner.execute).toHaveBeenCalledTimes(1);
            expect(runs.markFailed).not.toHaveBeenCalled();
        });

        it('runs as today when the API cannot answer', async () => {
            runs.hasLaterClaim.mockRejectedValue(new Error('Unknown remote method'));
            runs.hasLaterClaimInFlight.mockRejectedValue(new Error('Unknown remote method'));

            await registeredConfig.run(payload, params);

            expect(runner.execute).toHaveBeenCalledTimes(1);
            expect(agents.releaseAfterRun).toHaveBeenCalledWith(AGENT_ID, NEXT_SLOT, 'completed');
        });
    });
});
