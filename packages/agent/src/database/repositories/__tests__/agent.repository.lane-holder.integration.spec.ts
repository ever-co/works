import { randomUUID } from 'node:crypto';
import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../../__tests__/agent-database-engines.test-helpers';
import { Agent, AgentScope, AgentStatus } from '../../../entities/agent.entity';
import { User } from '../../../entities/user.entity';
import { AgentRepository } from '../agent.repository';

/**
 * A person holds one Agent per lane across all their workspaces, archived
 * ones included. The lookup finds that Agent wherever it is, and never
 * another person's.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentRepository.findLaneHolder ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agents: Repository<Agent>;
        let repository: AgentRepository;
        let people = 0;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            agents = dataSource.getRepository(Agent);
            repository = new AgentRepository(agents);
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function person(): Promise<string> {
            people += 1;
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: `lane-holder-${people}`,
                    email: `lane-holder-${people}@example.com`,
                    password: 'x',
                } as Partial<User>),
            );
            return user.id;
        }

        async function agentOn(
            userId: string,
            lane: string,
            fields: Partial<Agent> = {},
        ): Promise<Agent> {
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Research ${lane}`,
                    slug: `research-${lane}-${userId.slice(0, 8)}`,
                    status: AgentStatus.ACTIVE,
                    permissions: {},
                    lane,
                    ...fields,
                } as Partial<Agent>),
            );
        }

        it('finds the Agent in another workspace', async () => {
            const marie = await person();
            const gardenClub = randomUUID();
            const inOrganization = await agentOn(marie, 'research', {
                organizationId: gardenClub,
            });

            const holder = await repository.findLaneHolder(marie, 'research');

            expect(holder?.id).toBe(inOrganization.id);
            expect(holder?.organizationId).toBe(gardenClub);
        });

        it('finds an archived Agent', async () => {
            const marie = await person();
            const archived = await agentOn(marie, 'content', { status: AgentStatus.ARCHIVED });

            const holder = await repository.findLaneHolder(marie, 'content');

            expect(holder?.id).toBe(archived.id);
            expect(holder?.status).toBe(AgentStatus.ARCHIVED);
        });

        it("never answers with another person's Agent", async () => {
            const marie = await person();
            const tom = await person();
            await agentOn(tom, 'research');

            expect(await repository.findLaneHolder(marie, 'research')).toBeNull();
        });
    },
);
