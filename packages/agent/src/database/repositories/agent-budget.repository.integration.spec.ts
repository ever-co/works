import { DataSource } from 'typeorm';
import { AGENT_BUDGET_CAP_CENTS_MAX } from '@ever-works/contracts';
import { AgentBudget } from '@src/entities/agent-budget.entity';
import { ENTITIES } from '../_entities-inventory';
import { AgentBudgetRepository } from './agent-budget.repository';

/**
 * `AgentBudgetRepository.upsert` had no caller until the per-Agent cap
 * became writable, so its SQL never ran. Pinned on better-sqlite3 (the
 * CI and e2e driver): a first cap inserts the row, a second one updates
 * that same row and leaves the columns it was not given alone.
 */
describe('AgentBudgetRepository over a real database (integration)', () => {
    let dataSource: DataSource;
    let budgets: AgentBudgetRepository;

    const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const OTHER_AGENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        // No parent `agents` rows are seeded: these specs pin the budget
        // table's own upsert, not its foreign key (the migrations own it).
        await dataSource.query('PRAGMA foreign_keys = OFF');
        budgets = new AgentBudgetRepository(dataSource.getRepository(AgentBudget));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(AgentBudget).clear();
    });

    it('inserts the first cap with the column defaults', async () => {
        const row = await budgets.upsert(AGENT, { capCents: 5000, intervalUnit: 'month' });

        expect(row.agentId).toBe(AGENT);
        expect(row.capCents).toBe(5000);
        expect(row.intervalUnit).toBe('month');
        expect(row.currency).toBe('usd');
        expect(row.allowOverage).toBe(false);
    });

    it('updates the same row on a second cap and keeps the columns it was not given', async () => {
        const first = await budgets.upsert(AGENT, {
            capCents: 5000,
            intervalUnit: 'week',
            allowOverage: true,
        });

        const second = await budgets.upsert(AGENT, { capCents: 900, intervalUnit: 'week' });

        expect(second.id).toBe(first.id);
        expect(second.capCents).toBe(900);
        expect(second.allowOverage).toBe(true);
        expect(await dataSource.getRepository(AgentBudget).count()).toBe(1);
    });

    it("never touches another Agent's row", async () => {
        await budgets.upsert(OTHER_AGENT, { capCents: 100, intervalUnit: 'day' });

        await budgets.upsert(AGENT, { capCents: 5000, intervalUnit: 'month' });
        await budgets.deleteByAgentId(AGENT);

        expect(await budgets.findByAgentId(AGENT)).toBeNull();
        const other = await budgets.findByAgentId(OTHER_AGENT);
        expect(other?.capCents).toBe(100);
    });

    it('stores the largest cap the column holds', async () => {
        const row = await budgets.upsert(AGENT, {
            capCents: AGENT_BUDGET_CAP_CENTS_MAX,
            intervalUnit: 'month',
        });

        expect(row.capCents).toBe(AGENT_BUDGET_CAP_CENTS_MAX);
    });
});
