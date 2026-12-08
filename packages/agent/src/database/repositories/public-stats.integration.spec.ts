import { DataSource, type Repository, type SelectQueryBuilder } from 'typeorm';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { AgentRun } from '../../entities/agent-run.entity';
import { ENTITIES } from '../_entities-inventory';
import { AgentRepository } from './agent.repository';
import { AgentRunRepository } from './agent-run.repository';

/**
 * Public statistics (`GET /api/public/stats`) — the three aggregate reads
 * behind it, run against better-sqlite3 (what CI and the e2e stack run) so
 * the CASE/SUM, the `COUNT(DISTINCT CASE …)` and the `IN (…)` list are real
 * SQL, not a mocked builder. The Postgres rendering is pinned at the end.
 */
describe('public statistics counts (integration)', () => {
    let dataSource: DataSource;
    let runs: AgentRunRepository;
    let agents: AgentRepository;

    const USER = '11111111-1111-4111-8111-111111111111';
    const OURS_A = 'aaaaaaaa-0000-4000-8000-000000000001';
    const OURS_B = 'aaaaaaaa-0000-4000-8000-000000000002';
    const CUSTOMER = 'cccccccc-0000-4000-8000-000000000001';
    const NOBODY = 'dddddddd-0000-4000-8000-000000000001';
    const OWN = [OURS_A, OURS_B];

    const STARTED = new Date('2026-12-08T09:00:00.000Z');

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
        agents = new AgentRepository(dataSource.getRepository(Agent));
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(AgentRun).clear();
        await dataSource.getRepository(Agent).clear();
    });

    let agentSeq = 0;
    async function seedAgent(
        organizationId: string | null,
        status: AgentStatus = AgentStatus.ACTIVE,
    ): Promise<string> {
        agentSeq += 1;
        const repository = dataSource.getRepository(Agent);
        const agent = await repository.save(
            repository.create({
                userId: USER,
                organizationId,
                scope: AgentScope.TENANT,
                name: `Agent ${agentSeq}`,
                slug: `agent-${agentSeq}`,
                status,
                permissions: {},
            } as Partial<Agent>),
        );
        return agent.id;
    }

    function seedRun(
        agentId: string,
        organizationId: string | null,
        status: AgentRun['status'],
        started: boolean,
    ): Promise<AgentRun> {
        const repository = dataSource.getRepository(AgentRun);
        return repository.save(
            repository.create({
                userId: USER,
                agentId,
                organizationId,
                triggerKind: 'task',
                status,
                gateAttempts: 0,
                persistent: false,
                awaitingInput: false,
                interruptRequested: false,
                startedAt: started ? STARTED : null,
            } as Partial<AgentRun>),
        );
    }

    /**
     * Two of our Organizations, one customer and one personal account:
     * five runs running (two of them on the same Agent), one parked back to
     * `queued` after it had started, three finished, and three that never
     * started (queued, cancelled while queued, dispatch-failed).
     */
    async function seedInstance(): Promise<void> {
        const oursA = await seedAgent(OURS_A);
        const oursB = await seedAgent(OURS_B, AgentStatus.PAUSED);
        const customer = await seedAgent(CUSTOMER);
        const personal = await seedAgent(null, AgentStatus.DRAFT);
        await seedAgent(OURS_A, AgentStatus.ARCHIVED);

        await seedRun(oursA, OURS_A, 'running', true);
        await seedRun(oursA, OURS_A, 'running', true);
        await seedRun(oursB, OURS_B, 'running', true);
        await seedRun(customer, CUSTOMER, 'running', true);
        await seedRun(personal, null, 'running', true);

        await seedRun(oursA, OURS_A, 'queued', true);

        await seedRun(oursA, OURS_A, 'completed', true);
        await seedRun(customer, CUSTOMER, 'failed', true);
        await seedRun(personal, null, 'cancelled', true);

        await seedRun(customer, CUSTOMER, 'queued', false);
        await seedRun(customer, CUSTOMER, 'cancelled', false);
        await seedRun(oursB, OURS_B, 'failed', false);
    }

    describe('with the instance seeded', () => {
        beforeEach(seedInstance);

        it('counts running runs and the distinct Agents behind them, for all and for our own', async () => {
            expect(await runs.countRunningForPublicStats(OWN)).toEqual({
                all: { runs: 5, agents: 4 },
                own: { runs: 3, agents: 2 },
            });
        });

        it('counts runs that ever started and those that finished, for all and for our own', async () => {
            expect(await runs.countStartedForPublicStats(OWN)).toEqual({
                all: { started: 9, finished: 3 },
                own: { started: 5, finished: 1 },
            });
        });

        it('started minus finished is the running runs plus the one parked after it started', async () => {
            const totals = await runs.countStartedForPublicStats(OWN);
            const running = await runs.countRunningForPublicStats(OWN);
            expect(totals.all.started - totals.all.finished).toBe(running.all.runs + 1);
            expect(totals.own!.started - totals.own!.finished).toBe(running.own!.runs + 1);
        });

        it('counts every Agent that is not archived, for all and for our own', async () => {
            expect(await agents.countExistingForPublicStats(OWN)).toEqual({ all: 4, own: 2 });
        });

        it('answers no `own` figure when no Organization is given, and the same totals', async () => {
            expect(await runs.countRunningForPublicStats()).toEqual({
                all: { runs: 5, agents: 4 },
                own: null,
            });
            expect(await runs.countStartedForPublicStats([])).toEqual({
                all: { started: 9, finished: 3 },
                own: null,
            });
            expect(await agents.countExistingForPublicStats([])).toEqual({ all: 4, own: null });
        });

        it('answers zeros for an Organization with nothing in it, and ignores a repeated id', async () => {
            expect(await runs.countRunningForPublicStats([NOBODY])).toEqual({
                all: { runs: 5, agents: 4 },
                own: { runs: 0, agents: 0 },
            });
            expect(await runs.countStartedForPublicStats([OURS_A, OURS_A])).toEqual({
                all: { started: 9, finished: 3 },
                own: { started: 4, finished: 1 },
            });
            expect(await agents.countExistingForPublicStats([NOBODY, NOBODY])).toEqual({
                all: 4,
                own: 0,
            });
        });
    });

    it('answers zeros, not nulls, on an empty installation', async () => {
        expect(await runs.countRunningForPublicStats(OWN)).toEqual({
            all: { runs: 0, agents: 0 },
            own: { runs: 0, agents: 0 },
        });
        expect(await runs.countStartedForPublicStats(OWN)).toEqual({
            all: { started: 0, finished: 0 },
            own: { started: 0, finished: 0 },
        });
        expect(await agents.countExistingForPublicStats(OWN)).toEqual({ all: 0, own: 0 });
    });

    it('never goes down through the lifecycle the repository itself writes', async () => {
        const agentId = await seedAgent(OURS_A);
        const read = async () => ({
            ...(await runs.countStartedForPublicStats(OWN)).all,
            running: (await runs.countRunningForPublicStats(OWN)).all.runs,
        });
        const create = () =>
            runs.createQueued({
                agentId,
                userId: USER,
                triggerKind: 'task',
                organizationId: OURS_A,
            });

        const run = await create();
        // Queued: not started, not running.
        expect(await read()).toEqual({ started: 0, finished: 0, running: 0 });

        await runs.markStarted(run.id, null);
        expect(await read()).toEqual({ started: 1, finished: 0, running: 1 });

        // Parked back to `queued` (a fleet run out of quota): it still HAS started.
        await runs.parkQueued(run.id, 'usage-limit');
        expect(await read()).toEqual({ started: 1, finished: 0, running: 0 });

        // Leased again: the same run, not a second start.
        await runs.markStarted(run.id, null);
        expect(await read()).toEqual({ started: 1, finished: 0, running: 1 });

        await runs.markCompleted(run.id, null);
        expect(await read()).toEqual({ started: 1, finished: 1, running: 0 });

        // A run cancelled, and one whose dispatch failed, before either started: neither counts.
        const cancelled = await create();
        await runs.cancel(cancelled.id, USER);
        const undispatched = await create();
        await runs.markDispatchFailed(undispatched.id, 'enqueue failed');
        expect(await read()).toEqual({ started: 1, finished: 1, running: 0 });

        // A run cancelled while running did start, and has finished.
        const stopped = await create();
        await runs.markStarted(stopped.id, null);
        await runs.cancel(stopped.id, USER);
        expect(await read()).toEqual({ started: 2, finished: 2, running: 0 });
    });

    describe('PostgreSQL rendering', () => {
        async function postgres(): Promise<DataSource> {
            const pg = new DataSource({
                type: 'postgres',
                host: '127.0.0.1',
                username: 'unused',
                password: 'unused',
                database: 'unused',
                entities: ENTITIES,
            });
            await (pg as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
            return pg;
        }

        /** Run `call` over an unconnected Postgres DataSource; return the one statement it issued. */
        async function capture<T extends object>(
            orm: Repository<T>,
            call: () => Promise<unknown>,
        ): Promise<[string, unknown[]]> {
            const create = orm.createQueryBuilder.bind(orm);
            const emitted: Array<[string, unknown[]]> = [];
            jest.spyOn(orm, 'createQueryBuilder').mockImplementation(((alias: string) => {
                const qb = create(alias) as SelectQueryBuilder<T>;
                jest.spyOn(qb, 'getRawOne').mockImplementation(async () => {
                    emitted.push(qb.getQueryAndParameters());
                    return undefined;
                });
                return qb;
            }) as never);
            await call();
            expect(emitted).toHaveLength(1);
            return emitted[0];
        }

        afterEach(() => jest.restoreAllMocks());

        it('reads the running counts by status, with our Organizations bound as parameters', async () => {
            const orm = (await postgres()).getRepository(AgentRun);
            const [sql, parameters] = await capture(orm, () =>
                new AgentRunRepository(orm).countRunningForPublicStats(OWN),
            );

            expect(sql).toBe(
                'SELECT COUNT(*) AS "runs", COUNT(DISTINCT "run"."agentId") AS "agents", ' +
                    'SUM(CASE WHEN "run"."organizationId" IN ($1, $2) THEN 1 ELSE 0 END) AS "ownRuns", ' +
                    'COUNT(DISTINCT CASE WHEN "run"."organizationId" IN ($3, $4) THEN "run"."agentId" END) AS "ownAgents" ' +
                    'FROM "agent_runs" "run" WHERE "run"."status" = $5',
            );
            expect(parameters).toEqual([OURS_A, OURS_B, OURS_A, OURS_B, 'running']);
        });

        it('reads the totals from the runs that started, in one statement', async () => {
            const orm = (await postgres()).getRepository(AgentRun);
            const [sql, parameters] = await capture(orm, () =>
                new AgentRunRepository(orm).countStartedForPublicStats(OWN),
            );

            expect(sql).toBe(
                'SELECT COUNT(*) AS "started", ' +
                    `SUM(CASE WHEN "run"."status" IN ('completed', 'failed', 'cancelled') THEN 1 ELSE 0 END) AS "finished", ` +
                    'SUM(CASE WHEN "run"."organizationId" IN ($1, $2) THEN 1 ELSE 0 END) AS "ownStarted", ' +
                    `SUM(CASE WHEN "run"."organizationId" IN ($3, $4) AND "run"."status" IN ('completed', 'failed', 'cancelled') THEN 1 ELSE 0 END) AS "ownFinished" ` +
                    'FROM "agent_runs" "run" WHERE "run"."startedAt" IS NOT NULL',
            );
            expect(parameters).toEqual([OURS_A, OURS_B, OURS_A, OURS_B]);
        });

        it('selects no Organization column at all when none is configured', async () => {
            const orm = (await postgres()).getRepository(AgentRun);
            const [sql, parameters] = await capture(orm, () =>
                new AgentRunRepository(orm).countRunningForPublicStats([]),
            );

            expect(sql).toBe(
                'SELECT COUNT(*) AS "runs", COUNT(DISTINCT "run"."agentId") AS "agents" ' +
                    'FROM "agent_runs" "run" WHERE "run"."status" = $1',
            );
            expect(parameters).toEqual(['running']);
        });

        it('counts the Agents that are not archived', async () => {
            const orm = (await postgres()).getRepository(Agent);
            const [sql, parameters] = await capture(orm, () =>
                new AgentRepository(orm).countExistingForPublicStats(OWN),
            );

            expect(sql).toBe(
                'SELECT COUNT(*) AS "agents", ' +
                    'SUM(CASE WHEN "agent"."organizationId" IN ($1, $2) THEN 1 ELSE 0 END) AS "ownAgents" ' +
                    'FROM "agents" "agent" WHERE "agent"."status" != $3',
            );
            expect(parameters).toEqual([OURS_A, OURS_B, 'archived']);
        });
    });
});
