import { DataSource } from 'typeorm';
import { ENTITIES } from '@src/database/_entities-inventory';
import { AgentRunRepository } from '@src/database/repositories/agent-run.repository';
import { AgentRun } from '@src/entities/agent-run.entity';
import { Agent, AgentStatus } from '@src/entities/agent.entity';
import { Task } from '@src/entities/task.entity';
import { AgentRunSweeperService } from '../agent-run-sweeper.service';
import { DEFAULT_RUN_ADMISSION_CHAIN, withWorkBudgetAdmission } from '../run-admission-chain';
import {
    QUEUED_REASON_AGENT_PAUSED,
    QUEUED_REASON_CONCURRENCY,
    RunDispatchGateService,
} from '../run-dispatch-gate.service';

/**
 * Seven runs wait for a paused Agent. The Resume must start every one that can
 * start, whatever the first one says, and the sweep must come back for the rest.
 * Run against a real database, because which run is "the next one" is SQL.
 */
describe('RunDispatchGateService: a Resume starts all runs that wait', () => {
    const USER = '11111111-1111-4111-8111-111111111111';
    const COLLEAGUE = '22222222-2222-4222-8222-222222222222';
    const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const WORK_OVER_CAP = '33333333-3333-4333-8333-333333333333';
    const WORK_B = '44444444-4444-4444-8444-444444444444';
    const WORK_C = '55555555-5555-4555-8555-555555555555';
    const ENV_KEYS = [
        'AGENT_MAX_CONCURRENT_RUNS_PER_WORK',
        'AGENT_MAX_CONCURRENT_RUNS_PER_ORG',
        'AGENT_RUN_STUCK_SWEEP_MINUTES',
        'CREDITS_ENFORCEMENT',
    ];
    const savedEnv: Record<string, string | undefined> = {};

    let dataSource: DataSource;
    let runs: AgentRunRepository;
    let enqueue: jest.Mock;
    let isPaused: boolean;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        runs = new AgentRunRepository(dataSource.getRepository(AgentRun));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        for (const key of ENV_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        isPaused = false;
        enqueue = jest.fn().mockResolvedValue({ runId: 'job-1' });
        await dataSource.getRepository(AgentRun).clear();
        await dataSource.query('DELETE FROM tasks');
        await dataSource.query('DELETE FROM agents');
    });

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    const makeGate = () => {
        const agentBrake = { shouldHaltForAgent: jest.fn(async () => ({ halted: isPaused })) };
        const gate = new RunDispatchGateService(
            runs,
            { enqueue } as never,
            undefined,
            undefined,
            undefined,
            undefined,
            agentBrake,
        );
        const budget = {
            shouldParkForWorkBudget: jest.fn(
                async (input: { workId: string }) => input.workId === WORK_OVER_CAP,
            ),
        };
        return gate.withAdmissionChain(
            withWorkBudgetAdmission(DEFAULT_RUN_ADMISSION_CHAIN, budget as never),
        );
    };

    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

    async function seedAgent(status: AgentStatus): Promise<void> {
        const repo = dataSource.getRepository(Agent);
        await repo.save(
            repo.create({
                id: AGENT,
                userId: USER,
                name: 'Researcher',
                slug: 'researcher',
                scope: 'tenant',
                status,
                permissions: {},
            } as Partial<Agent>),
        );
    }

    /** Held run number `n`, the lowest number being the oldest. */
    async function seedHeld(n: number, workId: string, over: Partial<AgentRun> = {}) {
        const taskId = uuid(900 + n);
        const tasks = dataSource.getRepository(Task);
        await tasks.save(
            tasks.create({
                id: taskId,
                userId: USER,
                slug: `T-${n}`,
                title: `Task ${n}`,
                createdByType: 'user',
                createdById: USER,
            }),
        );
        const repo = dataSource.getRepository(AgentRun);
        await repo.save(
            repo.create({
                id: uuid(n),
                userId: USER,
                agentId: AGENT,
                triggerKind: 'task',
                status: 'queued',
                queuedReason: QUEUED_REASON_AGENT_PAUSED,
                workId,
                taskId,
                createdAt: new Date(Date.now() - 60_000 + n * 1000),
                ...over,
            }),
        );
    }

    async function runNumber(n: number): Promise<AgentRun> {
        return dataSource.getRepository(AgentRun).findOneByOrFail({ id: uuid(n) });
    }

    it('starts the runs of other Works when the first one is over its cap', async () => {
        await seedHeld(1, WORK_OVER_CAP);
        await seedHeld(2, WORK_B);
        await seedHeld(3, WORK_C);

        const result = await makeGate().promoteParkedForAgent(AGENT);

        expect(result.promoted).toBe(2);
        expect(enqueue.mock.calls.map(([job]) => job.runId)).toEqual([uuid(2), uuid(3)]);
        expect((await runNumber(1)).queuedReason).toBe('work-budget');
    });

    it('goes on when only one Work is full, and stops when the account is', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_WORK = '1';
        await seedHeld(1, WORK_B);
        await seedHeld(2, WORK_B);
        await seedHeld(3, WORK_C);

        const result = await makeGate().promoteParkedForAgent(AGENT);
        expect(result.promoted).toBe(2);
        expect((await runNumber(2)).queuedReason).toBe(QUEUED_REASON_CONCURRENCY);

        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_WORK = '10';
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_ORG = '2';
        await seedHeld(4, WORK_B);
        await seedHeld(5, WORK_C);
        const full = await makeGate().promoteParkedForAgent(AGENT);
        expect(full.promoted).toBe(0);
        expect((await runNumber(5)).queuedReason).toBe(QUEUED_REASON_AGENT_PAUSED);
    });

    it('starts the runs of the others when one person has no free place', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_ORG = '1';
        await seedHeld(1, WORK_B, { status: 'running', queuedReason: null, userId: COLLEAGUE });
        await seedHeld(2, WORK_B, { userId: COLLEAGUE });
        await seedHeld(3, WORK_C);

        const result = await makeGate().promoteParkedForAgent(AGENT);

        expect(result.promoted).toBe(1);
        expect(enqueue.mock.calls.map(([job]) => job.runId)).toEqual([uuid(3)]);
        expect((await runNumber(2)).status).toBe('queued');
    });

    it('keeps a run that waited for a day out of reach of the stuck sweep', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_WORK = '1';
        const yesterday = new Date(Date.now() - 24 * 60 * 60_000);
        await seedHeld(1, WORK_B);
        await seedHeld(2, WORK_B, { createdAt: yesterday });
        await seedHeld(3, WORK_B, { createdAt: new Date(yesterday.getTime() + 1000) });

        await makeGate().promoteParkedForAgent(AGENT);
        await dataSource.getRepository(AgentRun).update(uuid(2), { startedAt: new Date() });
        await new AgentRunSweeperService(runs, makeGate()).sweepStuckRuns();

        expect((await runNumber(2)).queuedReason).toBeNull();
        expect((await runNumber(3)).status).toBe('queued');
        expect((await runNumber(3)).queuedReason).toBe(QUEUED_REASON_CONCURRENCY);
    });

    it('ends a held run whose Task was deleted instead of starting it', async () => {
        await seedHeld(1, WORK_B);
        await seedHeld(2, WORK_B);
        await dataSource.getRepository(Task).delete(uuid(901));

        const result = await makeGate().promoteParkedForAgent(AGENT);

        expect(result.promoted).toBe(1);
        expect((await runNumber(1)).status).toBe('cancelled');
        expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it('stops as soon as the Agent is paused again', async () => {
        await seedHeld(1, WORK_B);
        await seedHeld(2, WORK_C);
        enqueue.mockImplementation(async () => {
            isPaused = true;
            return { runId: 'job-1' };
        });

        const result = await makeGate().promoteParkedForAgent(AGENT);

        expect(result.promoted).toBe(1);
        expect((await runNumber(2)).queuedReason).toBe(QUEUED_REASON_AGENT_PAUSED);
    });

    it('the sweep starts what is left, but never for an Agent that is paused', async () => {
        await seedHeld(1, WORK_B);
        await seedHeld(2, WORK_C);
        const sweeper = new AgentRunSweeperService(runs, makeGate());

        await seedAgent(AgentStatus.PAUSED);
        await sweeper.releaseAgentPauseWaits();
        expect(enqueue).not.toHaveBeenCalled();

        await dataSource.getRepository(Agent).update(AGENT, { status: AgentStatus.ACTIVE });
        await sweeper.releaseAgentPauseWaits();
        expect(enqueue).toHaveBeenCalledTimes(2);
    });
});
