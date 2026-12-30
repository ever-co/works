import { DataSource } from 'typeorm';
import type { AgentRunModelRouting } from '@ever-works/contracts';
import type { UserBudgetSummary } from '../../budgets/budget.service';
import { AccountBudgetGuardService } from '@src/budgets/account-budget-guard.service';
import { ENTITIES } from '@src/database/_entities-inventory';
import { AgentBudgetRepository } from '@src/database/repositories/agent-budget.repository';
import { AgentRunRepository } from '@src/database/repositories/agent-run.repository';
import { ModelAccountRepository } from '@src/database/repositories/model-account.repository';
import { PluginUsageRepository } from '@src/database/repositories/plugin-usage.repository';
import { AgentBudget } from '@src/entities/agent-budget.entity';
import { AgentRun } from '@src/entities/agent-run.entity';
import { ModelAccount } from '@src/entities/model-account.entity';
import { PluginUsageCapability, PluginUsageEvent } from '@src/entities/plugin-usage-event.entity';
import { UsageOutcome } from '@src/entities/_types';
import { AgentLiveBlockService } from '../agent-live-block.service';

/**
 * What stops an Agent although nobody paused it, read from a real database:
 * the sums, the period and "the account that answered last" are SQL.
 */
describe('AgentLiveBlockService', () => {
    const USER = '11111111-1111-4111-8111-111111111111';
    const AGENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const AGENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const AGENT_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const WORK = '33333333-3333-4333-8333-333333333333';
    const ACCOUNT_1 = '66666666-6666-4666-8666-666666666666';
    const ACCOUNT_2 = '77777777-7777-4777-8777-777777777777';
    const NOW = new Date('2026-09-15T12:00:00.000Z');
    const LAST_MONTH = new Date('2026-08-20T12:00:00.000Z');

    let dataSource: DataSource;
    let budgets: AgentBudgetRepository;
    let usage: PluginUsageRepository;
    let runs: AgentRunRepository;
    let modelAccounts: ModelAccountRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        budgets = new AgentBudgetRepository(dataSource.getRepository(AgentBudget));
        usage = new PluginUsageRepository(dataSource.getRepository(PluginUsageEvent));
        runs = new AgentRunRepository(dataSource.getRepository(AgentRun));
        modelAccounts = new ModelAccountRepository(dataSource.getRepository(ModelAccount));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(AgentBudget).clear();
        await dataSource.getRepository(PluginUsageEvent).clear();
        await dataSource.getRepository(AgentRun).clear();
        await dataSource.getRepository(ModelAccount).clear();
    });

    const makeService = (account?: { blocked: boolean }) => {
        const summarize = jest.fn(async () => (account ?? null) as UserBudgetSummary | null);
        const guard = { summarize } as unknown as AccountBudgetGuardService;
        return new AgentLiveBlockService(budgets, usage, runs, modelAccounts, guard);
    };

    const find = (agentIds: string[], account?: { blocked: boolean }) =>
        makeService(account).findForAgents(USER, agentIds, NOW);

    const setCap = async (agentId: string, capCents: number, over: Partial<AgentBudget> = {}) => {
        const repository = dataSource.getRepository(AgentBudget);
        await repository.save(
            repository.create({ agentId, capCents, intervalUnit: 'month', ...over }),
        );
    };

    const spend = async (
        agentId: string,
        costCents: number,
        over: Partial<PluginUsageEvent> = {},
    ) => {
        const repository = dataSource.getRepository(PluginUsageEvent);
        await repository.save(
            repository.create({
                userId: USER,
                workId: WORK,
                agentId,
                pluginId: 'openrouter',
                capability: PluginUsageCapability.AI,
                units: 1,
                costCents,
                currency: 'usd',
                occurredAt: NOW,
                ...over,
            }),
        );
    };

    const addAccount = async (id: string, label: string, health: ModelAccount['health']) => {
        const repository = dataSource.getRepository(ModelAccount);
        await repository.save(
            repository.create({
                id,
                label,
                health,
                userId: USER,
                workspaceKey: `user:${USER}`,
                providerPluginId: 'openai',
                position: health === 'invalid' ? 0 : 1,
            }),
        );
    };

    const addRun = async (
        agentId: string,
        status: AgentRun['status'],
        minutesAgo: number,
        accountId?: string,
    ) => {
        const repository = dataSource.getRepository(AgentRun);
        const modelRouting = accountId ? ({ accountId } as AgentRunModelRouting) : null;
        await repository.save(
            repository.create({
                userId: USER,
                agentId,
                status,
                triggerKind: 'manual',
                finishedAt: new Date(NOW.getTime() - minutesAgo * 60_000),
                modelRouting,
            }),
        );
    };

    it('finds the Agents of a list whose budget is used up this month', async () => {
        await setCap(AGENT_A, 1000);
        await setCap(AGENT_B, 1000);
        await spend(AGENT_A, 600);
        await spend(AGENT_A, 400);
        await spend(AGENT_B, 999);
        await spend(AGENT_C, 5000);

        const blocks = await find([AGENT_A, AGENT_B, AGENT_C]);

        expect([...blocks]).toEqual([[AGENT_A, { kind: 'cap', scope: 'agent' }]]);
    });

    it('counts neither the money of another month nor a failed call', async () => {
        await setCap(AGENT_A, 1000);
        await spend(AGENT_A, 900, { occurredAt: LAST_MONTH });
        await spend(AGENT_A, 900, { outcome: UsageOutcome.FAILED });
        await spend(AGENT_A, 500);

        expect((await find([AGENT_A])).size).toBe(0);
    });

    it('sums each period once, however many Agents share it', async () => {
        const sums = jest.spyOn(usage, 'getTotalSpendCentsForAgents');
        await setCap(AGENT_A, 1000);
        await setCap(AGENT_B, 1000);
        await setCap(AGENT_C, 100, { intervalUnit: 'day' });
        await spend(AGENT_C, 100, { occurredAt: LAST_MONTH });

        expect((await find([AGENT_A, AGENT_B, AGENT_C])).size).toBe(0);
        expect(sums).toHaveBeenCalledTimes(2);
        sums.mockRestore();
    });

    it('an account-wide cap that is reached stops every Agent of its owner', async () => {
        const blocks = await find([AGENT_A, AGENT_B], { blocked: true });

        expect(blocks.get(AGENT_A)).toEqual({ kind: 'cap', scope: 'account' });
        expect(blocks.get(AGENT_B)).toEqual({ kind: 'cap', scope: 'account' });
        expect((await find([AGENT_A], { blocked: false })).size).toBe(0);
    });

    it('names the refused key of an Agent whose last run failed', async () => {
        await addAccount(ACCOUNT_1, 'Team key', 'invalid');
        await addRun(AGENT_A, 'completed', 60, ACCOUNT_1);
        await addRun(AGENT_A, 'failed', 5);

        const blocks = await find([AGENT_A, AGENT_B]);

        const refusedKey = { kind: 'credential', accountId: ACCOUNT_1, accountLabel: 'Team key' };
        expect([...blocks]).toEqual([[AGENT_A, refusedKey]]);
    });

    it('says nothing about a key once it works, or once another one answers', async () => {
        await addAccount(ACCOUNT_1, 'Team key', 'working');
        await addAccount(ACCOUNT_2, 'Old key', 'invalid');
        await addRun(AGENT_A, 'completed', 60, ACCOUNT_1);
        await addRun(AGENT_A, 'failed', 5);
        await addRun(AGENT_B, 'failed', 60, ACCOUNT_2);
        await addRun(AGENT_B, 'completed', 5, ACCOUNT_1);

        expect((await find([AGENT_A, AGENT_B])).size).toBe(0);
    });

    it('claims nothing when a read fails', async () => {
        await addAccount(ACCOUNT_1, 'Team key', 'invalid');
        await addRun(AGENT_A, 'failed', 5, ACCOUNT_1);
        jest.spyOn(budgets, 'findByAgentIds').mockRejectedValueOnce(new Error('db down'));

        const blocks = await find([AGENT_A]);

        expect(blocks.get(AGENT_A)).toMatchObject({ kind: 'credential' });
    });
});
