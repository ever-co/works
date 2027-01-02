import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentRepository } from './agent.repository';

/**
 * A heartbeat its spending cap refused never ran: the Agent goes back to
 * its schedule with its failure count as it was, so a capped Agent waits for
 * the next budget period instead of stopping for good.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentRepository.releaseAfterUncountedRun ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agents: Repository<Agent>;
        let repository: AgentRepository;
        let userId: string;
        let slugSeq = 0;

        const DUE_AT = new Date('2026-12-21T09:00:00.000Z');
        const NEXT_SLOT = new Date('2026-12-21T10:00:00.000Z');

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'capped-agent-owner',
                    email: 'capped-agent-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            agents = dataSource.getRepository(Agent);
            repository = new AgentRepository(agents);
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function scheduledAgent(over: Partial<Agent> = {}): Promise<Agent> {
            slugSeq += 1;
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Weekly digest ${slugSeq}`,
                    slug: `weekly-digest-${slugSeq}`,
                    status: AgentStatus.ACTIVE,
                    permissions: {},
                    heartbeatCadence: '0 * * * *',
                    nextHeartbeatAt: DUE_AT,
                    errorCount: 0,
                    pauseAfterFailures: 3,
                    ...over,
                } as Partial<Agent>),
            );
        }

        async function claim(agent: Agent): Promise<void> {
            await agents.update(agent.id, { nextHeartbeatAt: DUE_AT });
            await expect(repository.tryClaimForRun(agent.id)).resolves.toEqual(DUE_AT);
        }

        it('keeps the failure count, says why the run did not happen and keeps the schedule', async () => {
            const agent = await scheduledAgent({ errorCount: 2 });
            await claim(agent);

            await repository.releaseAfterUncountedRun(agent.id, NEXT_SLOT, 'budget-blocked');

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.status).toBe(AgentStatus.ACTIVE);
            expect(row.errorCount).toBe(2);
            expect(row.nextHeartbeatAt).toEqual(NEXT_SLOT);
            expect(row.lastRunStatus).toBe('budget-blocked');
        });

        it('keeps a capped Agent on its schedule however many ticks the cap refuses', async () => {
            const agent = await scheduledAgent();

            for (let tick = 0; tick < 5; tick += 1) {
                await claim(agent);
                await repository.releaseAfterUncountedRun(agent.id, NEXT_SLOT, 'budget-blocked');
            }

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.status).toBe(AgentStatus.ACTIVE);
            expect(row.errorCount).toBe(0);
            expect(row.nextHeartbeatAt).toEqual(NEXT_SLOT);
        });

        it('leaves earlier failures for the next real failure to count', async () => {
            const agent = await scheduledAgent({ errorCount: 2 });
            await claim(agent);
            await repository.releaseAfterUncountedRun(agent.id, NEXT_SLOT, 'budget-blocked');
            await claim(agent);

            await expect(repository.incrementErrorCount(agent.id, NEXT_SLOT)).resolves.toEqual({
                paused: true,
            });

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.status).toBe(AgentStatus.ERROR);
            expect(row.errorCount).toBe(3);
        });

        it('sends an Agent its failures had stopped back to error after a refused "Run now"', async () => {
            const agent = await scheduledAgent({
                status: AgentStatus.ERROR,
                errorCount: 3,
                nextHeartbeatAt: null,
            });
            await expect(repository.tryClaimForManualRun(agent.id)).resolves.not.toBeNull();

            await repository.releaseAfterUncountedRun(agent.id, NEXT_SLOT, 'budget-blocked');

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.status).toBe(AgentStatus.ERROR);
            expect(row.errorCount).toBe(3);
            expect(row.nextHeartbeatAt).toBeNull();
            expect(row.lastRunStatus).toBe('budget-blocked');
        });

        it('leaves an Agent archived during the run archived', async () => {
            const agent = await scheduledAgent();
            await claim(agent);
            await repository.archiveById(agent.id);

            await repository.releaseAfterUncountedRun(agent.id, NEXT_SLOT, 'budget-blocked');

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.status).toBe(AgentStatus.ARCHIVED);
            expect(row.lastRunStatus).toBe('budget-blocked');
        });
    },
);
