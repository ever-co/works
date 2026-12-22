import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import type { AgentBudgetRepository } from '../../database/repositories/agent-budget.repository';
import type { AgentMembershipRepository } from '../../database/repositories/agent-membership.repository';
import { AgentRepository } from '../../database/repositories/agent.repository';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentsService } from '../agents.service';

/**
 * An Agent its failures stopped is resumed with a fresh count. Before, the
 * count stayed at the limit, so one more failed run stopped it again.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentsService resume and the failure count ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agents: Repository<Agent>;
        let repository: AgentRepository;
        let service: AgentsService;
        let userId: string;
        let slugSeq = 0;

        const NEXT_SLOT = new Date('2026-12-21T10:00:00.000Z');

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'resumed-agent-owner',
                    email: 'resumed-agent-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            agents = dataSource.getRepository(Agent);
            repository = new AgentRepository(agents);
            service = new AgentsService(
                repository,
                {} as AgentMembershipRepository,
                {} as AgentBudgetRepository,
            );
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function stoppedAgent(): Promise<Agent> {
            slugSeq += 1;
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Release notes ${slugSeq}`,
                    slug: `release-notes-${slugSeq}`,
                    status: AgentStatus.ERROR,
                    permissions: {},
                    heartbeatCadence: '0 * * * *',
                    nextHeartbeatAt: null,
                    lastRunStatus: 'failed',
                    errorCount: 3,
                    pauseAfterFailures: 3,
                } as Partial<Agent>),
            );
        }

        async function failOneHeartbeat(agent: Agent): Promise<{ paused: boolean }> {
            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.nextHeartbeatAt).not.toBeNull();
            await expect(repository.tryClaimForRun(agent.id)).resolves.not.toBeNull();
            return repository.incrementErrorCount(agent.id, NEXT_SLOT);
        }

        it('resumes an Agent in error with a fresh count, so one more failure does not stop it', async () => {
            const agent = await stoppedAgent();

            await service.resume(userId, agent.id);

            const resumed = await agents.findOneByOrFail({ id: agent.id });
            expect(resumed.status).toBe(AgentStatus.ACTIVE);
            expect(resumed.errorCount).toBe(0);
            await expect(failOneHeartbeat(agent)).resolves.toEqual({ paused: false });
            const afterFailure = await agents.findOneByOrFail({ id: agent.id });
            expect(afterFailure.status).toBe(AgentStatus.ACTIVE);
            expect(afterFailure.errorCount).toBe(1);
        });

        it('clears the count when an Agent paused after it errored is resumed', async () => {
            const agent = await stoppedAgent();
            await service.pause(userId, agent.id);

            await service.resume(userId, agent.id);

            const resumed = await agents.findOneByOrFail({ id: agent.id });
            expect(resumed.status).toBe(AgentStatus.ACTIVE);
            expect(resumed.errorCount).toBe(0);
        });

        it('keeps the count while the Agent is only paused', async () => {
            const agent = await stoppedAgent();

            await service.pause(userId, agent.id);

            const paused = await agents.findOneByOrFail({ id: agent.id });
            expect(paused.status).toBe(AgentStatus.PAUSED);
            expect(paused.errorCount).toBe(3);
        });
    },
);
