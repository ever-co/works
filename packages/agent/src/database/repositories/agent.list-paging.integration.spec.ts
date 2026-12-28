import { DataSource, type Repository } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';
import { Agent, AgentScope } from '../../entities/agent.entity';
import { AgentRepository } from './agent.repository';

/** "Load more" on the Agents tab reads the list page by page, by offset. */
describe('AgentRepository list paging', () => {
    let dataSource: DataSource;
    let agents: Repository<Agent>;
    let repository: AgentRepository;

    const OWNER = '11111111-1111-4111-8111-111111111111';
    const SAVED_AT = '2026-12-01 09:00:00.000';
    // Stored in this order, which is neither the order of the ids nor its reverse.
    const IDS = ['c', 'a', 'e', 'b', 'd'].map(
        (letter) => `${letter.repeat(8)}-0000-4000-8000-000000000000`,
    );

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        agents = dataSource.getRepository(Agent);
        repository = new AgentRepository(agents);
        for (const id of IDS) {
            const agent = agents.create({
                id,
                userId: OWNER,
                scope: AgentScope.TENANT,
                name: `Writer ${id[0]}`,
                slug: `writer-${id[0]}`,
                permissions: {},
            } as Partial<Agent>);
            await agents.save(agent);
        }
        await dataSource.query('UPDATE agents SET updatedAt = ?', [SAVED_AT]);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('gives Agents saved in the same moment one fixed order across the pages', async () => {
        const read: string[] = [];
        for (const offset of [0, 2, 4]) {
            const page = await repository.findByUserIdScoped(OWNER, { limit: 2, offset });
            expect(page.total).toBe(IDS.length);
            read.push(...page.rows.map((agent) => agent.id));
        }

        const newestIdFirst = [...IDS].sort().reverse();
        expect(read).toEqual(newestIdFirst);
    });
});
