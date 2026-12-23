import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentRepository } from './agent.repository';

/**
 * A heartbeat its budget refused waits about an hour before the next try.
 * Once the Agent's cap is saved, the Agent goes back to its next normal slot,
 * and nothing else about it changes.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentRepository.resumeBudgetRefusedHeartbeat ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agents: Repository<Agent>;
        let repository: AgentRepository;
        let userId: string;
        let slugSeq = 0;

        const NORMAL_SLOT = new Date('2026-12-22T10:05:00.000Z');
        const RETRY_SLOT = new Date('2026-12-22T11:00:00.000Z');

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'raised-cap-owner',
                    email: 'raised-cap-owner@example.com',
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

        async function refusedAgent(over: Partial<Agent> = {}): Promise<Agent> {
            slugSeq += 1;
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Price watcher ${slugSeq}`,
                    slug: `price-watcher-${slugSeq}`,
                    status: AgentStatus.ACTIVE,
                    permissions: {},
                    heartbeatCadence: '*/5 * * * *',
                    nextHeartbeatAt: RETRY_SLOT,
                    lastRunStatus: 'budget-blocked',
                    errorCount: 1,
                    ...over,
                } as Partial<Agent>),
            );
        }

        async function nextSlotOf(agent: Agent): Promise<Date | null | undefined> {
            const row = await agents.findOneByOrFail({ id: agent.id });
            return row.nextHeartbeatAt;
        }

        it('moves the retry of a refused heartbeat back to the next normal slot', async () => {
            const agent = await refusedAgent();

            await expect(
                repository.resumeBudgetRefusedHeartbeat(agent.id, NORMAL_SLOT),
            ).resolves.toBe(true);

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.nextHeartbeatAt).toEqual(NORMAL_SLOT);
            expect(row.status).toBe(AgentStatus.ACTIVE);
            expect(row.lastRunStatus).toBe('budget-blocked');
            expect(row.errorCount).toBe(1);
        });

        it('never moves a slot that is already the next one or earlier', async () => {
            const onTime = await refusedAgent({ nextHeartbeatAt: NORMAL_SLOT });
            const overdue = await refusedAgent({
                nextHeartbeatAt: new Date('2026-12-22T09:55:00.000Z'),
            });

            await expect(
                repository.resumeBudgetRefusedHeartbeat(onTime.id, NORMAL_SLOT),
            ).resolves.toBe(false);
            await expect(
                repository.resumeBudgetRefusedHeartbeat(overdue.id, NORMAL_SLOT),
            ).resolves.toBe(false);

            await expect(nextSlotOf(onTime)).resolves.toEqual(NORMAL_SLOT);
            await expect(nextSlotOf(overdue)).resolves.toEqual(
                new Date('2026-12-22T09:55:00.000Z'),
            );
        });

        it('leaves an Agent whose last heartbeat was not refused', async () => {
            const agent = await refusedAgent({ lastRunStatus: 'completed' });

            await expect(
                repository.resumeBudgetRefusedHeartbeat(agent.id, NORMAL_SLOT),
            ).resolves.toBe(false);
            await expect(nextSlotOf(agent)).resolves.toEqual(RETRY_SLOT);
        });

        it('leaves a paused heartbeat paused, with its slot', async () => {
            const pausedAt = new Date('2026-12-22T09:30:00.000Z');
            const agent = await refusedAgent({ heartbeatPausedAt: pausedAt });

            await expect(
                repository.resumeBudgetRefusedHeartbeat(agent.id, NORMAL_SLOT),
            ).resolves.toBe(false);

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.nextHeartbeatAt).toEqual(RETRY_SLOT);
            expect(row.heartbeatPausedAt).toEqual(pausedAt);
        });

        it.each([AgentStatus.PAUSED, AgentStatus.ARCHIVED, AgentStatus.ERROR, AgentStatus.RUNNING])(
            'leaves a %s Agent as it is',
            async (status) => {
                const agent = await refusedAgent({ status });

                await expect(
                    repository.resumeBudgetRefusedHeartbeat(agent.id, NORMAL_SLOT),
                ).resolves.toBe(false);

                const row = await agents.findOneByOrFail({ id: agent.id });
                expect(row.status).toBe(status);
                expect(row.nextHeartbeatAt).toEqual(RETRY_SLOT);
            },
        );

        it('gives no slot to an Agent that has none', async () => {
            const agent = await refusedAgent({ nextHeartbeatAt: null });

            await expect(
                repository.resumeBudgetRefusedHeartbeat(agent.id, NORMAL_SLOT),
            ).resolves.toBe(false);
            await expect(nextSlotOf(agent)).resolves.toBeNull();
        });
    },
);
