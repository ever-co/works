import { DataSource, type Repository } from 'typeorm';
import { AgentRun } from '../../entities/agent-run.entity';
import { ENTITIES } from '../_entities-inventory';
import { AgentRunRepository } from './agent-run.repository';

const USER = '11111111-1111-4111-8111-111111111111';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MINUTE_MS = 60_000;

/** Why a run failed, as it is written on the run and read back by the ledger. */
describe('AgentRunRepository: the reason a run failed', () => {
    let dataSource: DataSource;
    let rows: Repository<AgentRun>;
    let runs: AgentRunRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        rows = dataSource.getRepository(AgentRun);
        runs = new AgentRunRepository(rows);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await rows.clear();
    });

    async function seedRunning(startedMinutesAgo: number): Promise<string> {
        const run = await rows.save(
            rows.create({
                userId: USER,
                agentId: AGENT,
                triggerKind: 'task',
                status: 'running',
                startedAt: new Date(Date.now() - startedMinutesAgo * MINUTE_MS),
            }),
        );
        return run.id;
    }

    const read = (id: string) => rows.findOneByOrFail({ id });

    it('sorts the reason from the error text, and takes the one a caller knows', async () => {
        const sorted = await seedRunning(5);
        const told = await seedRunning(5);
        const unclear = await seedRunning(5);

        await runs.markFailed(sorted, 'Budget exceeded');
        await runs.markFailed(told, 'provider 429', 'provider-error');
        await runs.markFailed(unclear, 'provider 429');

        expect((await read(sorted)).failureCode).toBe('budget-stop');
        expect((await read(told)).failureCode).toBe('provider-error');
        expect((await read(unclear)).failureCode).toBe('unknown');
    });

    it('ends a run at its time limit once, and leaves a finished run as it is', async () => {
        const working = await seedRunning(61);
        const finished = await seedRunning(61);
        await runs.recordTimeLimit(working, 3600);
        await runs.markCompleted(finished, 'done');

        await expect(runs.failAtTimeLimit(working, 3600)).resolves.toBe(true);
        await expect(runs.failAtTimeLimit(working, 3600)).resolves.toBe(false);
        await expect(runs.failAtTimeLimit(finished, 3600)).resolves.toBe(false);

        const stopped = await read(working);
        expect(stopped.status).toBe('failed');
        expect(stopped.failureCode).toBe('timeout');
        expect(stopped.effectiveTimeoutSeconds).toBe(3600);
        expect(stopped.errorMessage).toContain('3600 seconds');
        const untouched = await read(finished);
        expect(untouched.status).toBe('completed');
        expect(untouched.failureCode).toBeNull();
    });

    it('records a swept run as silent unless the sweeper says it was the time limit', async () => {
        const silent = await seedRunning(400);
        const timedOut = await seedRunning(400);

        await runs.markStuckFailed([silent], 'stuck-timeout: no worker checkpoint');
        await runs.markStuckFailed([timedOut], 'stuck-timeout: no worker checkpoint', 'timeout');

        expect((await read(silent)).failureCode).toBe('swept-stale');
        expect((await read(timedOut)).failureCode).toBe('timeout');
    });

    it('lists only the runs that failed for the asked reasons', async () => {
        const budget = await seedRunning(5);
        const provider = await seedRunning(5);
        await seedRunning(5);
        await runs.markFailed(budget, 'Budget exceeded');
        await runs.markFailed(provider, 'provider 429', 'provider-error');
        const window = {
            from: new Date(Date.now() - 60 * MINUTE_MS),
            to: new Date(Date.now() + 60 * MINUTE_MS),
        };

        const filters = { failureCodes: ['budget-stop'] };
        const page = await runs.listLedgerPage(USER, window, filters, 50);

        expect(page.map((run) => run.id)).toEqual([budget]);
    });
});
