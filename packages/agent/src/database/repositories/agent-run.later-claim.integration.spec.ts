import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import {
    AgentRun,
    type AgentRunStatus,
    type AgentRunTriggerKind,
} from '../../entities/agent-run.entity';
import { User } from '../../entities/user.entity';
import { AgentRunRepository } from './agent-run.repository';

/**
 * A heartbeat the dispatcher's stuck sweep gave up on can still start, or
 * reach its end, after its Agent was claimed again. Its worker must be able
 * to tell, so it neither calls a model nor releases the later claim.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentRunRepository later claims ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let rows: Repository<AgentRun>;
        let agents: Repository<Agent>;
        let runs: AgentRunRepository;
        let userId: string;
        let slugSeq = 0;

        const CLAIMED_AT = new Date('2026-12-22T09:00:00.000Z');
        const RECLAIMED_AT = new Date('2026-12-22T10:05:00.000Z');

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'late-run-owner',
                    email: 'late-run-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            agents = dataSource.getRepository(Agent);
            rows = dataSource.getRepository(AgentRun);
            runs = new AgentRunRepository(rows);
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function scheduledAgent(): Promise<Agent> {
            slugSeq += 1;
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Nightly triage ${slugSeq}`,
                    slug: `nightly-triage-${slugSeq}`,
                    status: AgentStatus.RUNNING,
                    permissions: {},
                    heartbeatCadence: '0 * * * *',
                } as Partial<Agent>),
            );
        }

        async function runOf(
            agent: Agent,
            createdAt: Date,
            triggerKind: AgentRunTriggerKind = 'heartbeat',
            status: AgentRunStatus = 'queued',
        ): Promise<AgentRun> {
            const run = await runs.createQueued({ agentId: agent.id, userId, triggerKind });
            await rows.update(run.id, { createdAt, status });
            return run;
        }

        it('answers false while the run is the only claim of its Agent', async () => {
            const agent = await scheduledAgent();
            const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(false);
        });

        it('answers true once a later heartbeat of the same Agent is queued', async () => {
            const agent = await scheduledAgent();
            const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            await runOf(agent, RECLAIMED_AT, 'heartbeat', 'queued');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(true);
        });

        it('answers true for a later "Run now" that is running', async () => {
            const agent = await scheduledAgent();
            const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            await runOf(agent, RECLAIMED_AT, 'manual', 'running');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(true);
        });

        it('answers false when the later claim already ended', async () => {
            const agent = await scheduledAgent();
            const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            await runOf(agent, RECLAIMED_AT, 'heartbeat', 'completed');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(false);
        });

        it('answers false when only an earlier claim is still in flight', async () => {
            const agent = await scheduledAgent();
            await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            const mine = await runOf(agent, RECLAIMED_AT, 'heartbeat', 'cancelled');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(false);
        });

        it('answers false for a later Task run, which claims nothing', async () => {
            const agent = await scheduledAgent();
            const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            await runOf(agent, RECLAIMED_AT, 'task', 'running');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(false);
        });

        it("answers false for another Agent's later heartbeat", async () => {
            const agent = await scheduledAgent();
            const other = await scheduledAgent();
            const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            await runOf(other, RECLAIMED_AT, 'heartbeat', 'queued');

            await expect(runs.hasLaterClaimInFlight(mine.id)).resolves.toBe(false);
        });

        it('never lets two claims created in the same instant skip each other', async () => {
            const agent = await scheduledAgent();
            const first = await runOf(agent, CLAIMED_AT, 'heartbeat', 'running');
            const second = await runOf(agent, CLAIMED_AT, 'manual', 'queued');

            await expect(runs.hasLaterClaimInFlight(first.id)).resolves.toBe(false);
            await expect(runs.hasLaterClaimInFlight(second.id)).resolves.toBe(false);
        });

        it('answers false for an unknown run', async () => {
            await expect(
                runs.hasLaterClaimInFlight('00000000-0000-4000-8000-000000000000'),
            ).resolves.toBe(false);
        });

        describe('hasLaterClaim, asked when a run starts', () => {
            it.each<AgentRunStatus>(['completed', 'failed', 'queued', 'running'])(
                'answers true for a later heartbeat of the same Agent that is %s',
                async (status) => {
                    const agent = await scheduledAgent();
                    const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'queued');
                    await runOf(agent, RECLAIMED_AT, 'heartbeat', status);

                    await expect(runs.hasLaterClaim(mine.id)).resolves.toBe(true);
                },
            );

            it('answers true for a later "Run now" that already ended', async () => {
                const agent = await scheduledAgent();
                const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'queued');
                await runOf(agent, RECLAIMED_AT, 'manual', 'completed');

                await expect(runs.hasLaterClaim(mine.id)).resolves.toBe(true);
            });

            it('answers false while the run is the only claim of its Agent', async () => {
                const agent = await scheduledAgent();
                const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'queued');

                await expect(runs.hasLaterClaim(mine.id)).resolves.toBe(false);
            });

            it('answers false when only an earlier claim exists', async () => {
                const agent = await scheduledAgent();
                await runOf(agent, CLAIMED_AT, 'heartbeat', 'completed');
                const mine = await runOf(agent, RECLAIMED_AT, 'heartbeat', 'queued');

                await expect(runs.hasLaterClaim(mine.id)).resolves.toBe(false);
            });

            it('answers false for a later Task run, which claims nothing', async () => {
                const agent = await scheduledAgent();
                const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'queued');
                await runOf(agent, RECLAIMED_AT, 'task', 'completed');

                await expect(runs.hasLaterClaim(mine.id)).resolves.toBe(false);
            });

            it("answers false for another Agent's later heartbeat", async () => {
                const agent = await scheduledAgent();
                const other = await scheduledAgent();
                const mine = await runOf(agent, CLAIMED_AT, 'heartbeat', 'queued');
                await runOf(other, RECLAIMED_AT, 'heartbeat', 'completed');

                await expect(runs.hasLaterClaim(mine.id)).resolves.toBe(false);
            });

            it('never lets two claims created in the same instant skip each other', async () => {
                const agent = await scheduledAgent();
                const first = await runOf(agent, CLAIMED_AT, 'heartbeat', 'queued');
                const second = await runOf(agent, CLAIMED_AT, 'manual', 'completed');

                await expect(runs.hasLaterClaim(first.id)).resolves.toBe(false);
                await expect(runs.hasLaterClaim(second.id)).resolves.toBe(false);
            });

            it('answers false for an unknown run', async () => {
                await expect(
                    runs.hasLaterClaim('00000000-0000-4000-8000-000000000000'),
                ).resolves.toBe(false);
            });
        });
    },
);
