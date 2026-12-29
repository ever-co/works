import { DataSource } from 'typeorm';
import { ENTITIES } from '@src/database/_entities-inventory';
import type { AgentRunTerminalEvent } from '@src/database/agent-run-terminal.event';
import { AgentRunRepository } from '@src/database/repositories/agent-run.repository';
import { AgentRun } from '@src/entities/agent-run.entity';
import { Task } from '@src/entities/task.entity';
import { AgentRunSweeperService } from '../agent-run-sweeper.service';
import {
    QUEUED_REASON_AGENT_PAUSED,
    QUEUED_REASON_CONCURRENCY,
    QUEUED_REASON_INSUFFICIENT_CREDITS,
    RunDispatchGateService,
} from '../run-dispatch-gate.service';
import { WaitingRunsListener } from '../waiting-runs.listener';

/**
 * A run that waits for a free place or for credits starts when there is one,
 * in whatever Work it is, and is never ended for having waited long. Run against
 * a real database, because which run is "the next one" is SQL.
 */
describe('Runs that wait for a free place or for credits', () => {
    const USER = '11111111-1111-4111-8111-111111111111';
    const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const PAUSED_AGENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const ORGANIZATION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const WORK_A = '33333333-3333-4333-8333-333333333333';
    const WORK_B = '44444444-4444-4444-8444-444444444444';
    const ENV_KEYS = [
        'AGENT_MAX_CONCURRENT_RUNS_PER_WORK',
        'AGENT_MAX_CONCURRENT_RUNS_PER_ORG',
        'AGENT_RUN_STUCK_SWEEP_MINUTES',
        'CREDITS_ENFORCEMENT',
    ];
    const savedEnv: Record<string, string | undefined> = {};

    let dataSource: DataSource;
    let runs: AgentRunRepository;
    let gate: RunDispatchGateService;
    let listener: WaitingRunsListener;
    let enqueue: jest.Mock;
    let enqueueChat: jest.Mock;
    let hasCredits: boolean;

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
        hasCredits = true;
        enqueue = jest.fn().mockResolvedValue({ runId: 'job-1' });
        enqueueChat = jest.fn().mockResolvedValue({ runId: 'job-2' });
        await dataSource.getRepository(AgentRun).clear();
        await dataSource.query('DELETE FROM tasks');
        gate = new RunDispatchGateService(
            runs,
            { enqueue } as never,
            { shouldQueueForCredits: async () => !hasCredits } as never,
            { enqueue: enqueueChat } as never,
            undefined,
            undefined,
            {
                shouldHaltForAgent: async (agentId: string) => ({
                    halted: agentId === PAUSED_AGENT,
                }),
            } as never,
        );
        listener = new WaitingRunsListener(runs, gate);
    });

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60_000);

    /** Run number `n`, the lowest number being the oldest. */
    async function seedRun(n: number, over: Partial<AgentRun> = {}): Promise<void> {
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
                queuedReason: QUEUED_REASON_CONCURRENCY,
                workId: WORK_A,
                taskId,
                createdAt: new Date(Date.now() - 60_000 + n * 1000),
                ...over,
            }),
        );
    }

    async function runNumber(n: number): Promise<AgentRun> {
        return dataSource.getRepository(AgentRun).findOneByOrFail({ id: uuid(n) });
    }

    async function seedEnded(n: number, over: Partial<AgentRun> = {}): Promise<void> {
        await seedRun(n, {
            status: 'completed',
            queuedReason: null,
            startedAt: hoursAgo(1),
            ...over,
        });
    }

    const terminal = (n: number, over: Partial<AgentRunTerminalEvent> = {}) =>
        ({
            runId: uuid(n),
            agentId: AGENT,
            status: 'completed',
            finishedAt: new Date(),
            attentionReason: null,
            queuedReason: null,
            ...over,
        }) as AgentRunTerminalEvent;

    const startedRuns = () => enqueue.mock.calls.map(([job]) => job.runId);

    it('starts the run of another Work when the account was full', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_ORG = '1';
        await seedEnded(1);
        await seedRun(2, { workId: WORK_B });
        await seedRun(3, { workId: null });

        await listener.startNextAfter(terminal(1));
        expect(startedRuns()).toEqual([uuid(2)]);

        await dataSource.getRepository(AgentRun).update(uuid(2), {
            status: 'completed',
            startedAt: new Date(),
        });
        await listener.startNextAfter(terminal(2));
        expect(startedRuns()).toEqual([uuid(2), uuid(3)]);
    });

    it('starts the waiting run of the Work when an answer in a chat ends', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_WORK = '1';
        await seedEnded(1, { triggerKind: 'chat' });
        await seedRun(2);
        await seedRun(3);

        await listener.startNextAfter(terminal(1));

        expect(startedRuns()).toEqual([uuid(2)]);
        expect((await runNumber(3)).queuedReason).toBe(QUEUED_REASON_CONCURRENCY);
    });

    it('starts a run of the person when a run in an Organization ends', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_ORG = '1';
        await seedEnded(1, { organizationId: ORGANIZATION });
        await seedRun(2, { workId: WORK_B });

        await listener.startNextAfter(terminal(1));

        expect(startedRuns()).toEqual([uuid(2)]);
    });

    it('does not let a full Work or a paused Agent hold the others of the account', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_WORK = '1';
        await seedRun(1, { status: 'running', queuedReason: null, startedAt: new Date() });
        await seedRun(2);
        await seedRun(3, { workId: WORK_B, agentId: PAUSED_AGENT });
        await seedRun(4, { workId: WORK_B });

        const outcome = await gate.drainForAccount({ personalUserId: USER });

        expect(outcome).toEqual({ dispatched: true, runId: uuid(4) });
        expect((await runNumber(2)).queuedReason).toBe(QUEUED_REASON_CONCURRENCY);
        expect((await runNumber(3)).queuedReason).toBe(QUEUED_REASON_AGENT_PAUSED);
    });

    it('starts nothing after a run that had no place, or that the job runtime refused', async () => {
        await seedRun(1, { status: 'cancelled' });
        await seedRun(2, { status: 'failed', queuedReason: null, startedAt: null });
        await seedRun(3);

        await listener.startNextAfter(
            terminal(1, { status: 'cancelled', queuedReason: QUEUED_REASON_CONCURRENCY }),
        );
        await listener.startNextAfter(terminal(2, { status: 'failed' }));

        expect(enqueue).not.toHaveBeenCalled();
    });

    it('ends a waiting run whose Task was deleted and starts the one behind it', async () => {
        await seedEnded(1);
        await seedRun(2);
        await seedRun(3);
        await dataSource.getRepository(Task).delete(uuid(902));

        await listener.startNextAfter(terminal(1));

        expect((await runNumber(2)).status).toBe('cancelled');
        expect(startedRuns()).toEqual([uuid(3)]);
    });

    it('starts what waited for credits when they come, and stops when they are gone', async () => {
        process.env.CREDITS_ENFORCEMENT = 'on';
        const waiting = { queuedReason: QUEUED_REASON_INSUFFICIENT_CREDITS };
        await seedRun(1, { ...waiting, createdAt: hoursAgo(9) });
        await seedRun(2, { ...waiting, workId: WORK_B, organizationId: ORGANIZATION });
        await seedRun(3, waiting);
        enqueue.mockImplementation(async (job: { runId: string }) => {
            if (job.runId === uuid(2)) hasCredits = false;
            return { runId: 'job-1' };
        });

        hasCredits = false;
        await listener.startWhatWaitedForCredits({ userId: USER });
        expect(enqueue).not.toHaveBeenCalled();

        hasCredits = true;
        await listener.startWhatWaitedForCredits({ userId: USER });
        expect(startedRuns()).toEqual([uuid(1), uuid(2)]);
        expect((await runNumber(3)).queuedReason).toBe(QUEUED_REASON_INSUFFICIENT_CREDITS);
    });

    it('the sweep never ends them for their age, and starts what can start', async () => {
        process.env.AGENT_MAX_CONCURRENT_RUNS_PER_WORK = '1';
        process.env.CREDITS_ENFORCEMENT = 'on';
        const old = { createdAt: hoursAgo(7) };
        await seedRun(1, { status: 'running', queuedReason: null, startedAt: new Date() });
        await seedRun(2, old);
        await seedRun(3, { ...old, workId: null, organizationId: ORGANIZATION });
        await seedRun(4, {
            ...old,
            workId: WORK_B,
            queuedReason: QUEUED_REASON_INSUFFICIENT_CREDITS,
        });

        const summary = await new AgentRunSweeperService(runs, gate).sweepStuckRuns();

        expect(summary.swept).toBe(0);
        expect((await runNumber(2)).status).toBe('queued');
        expect([...startedRuns()].sort()).toEqual([uuid(3), uuid(4)]);
    });
});
