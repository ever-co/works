import { BudgetOwnerType } from '@src/entities/_types';
import { BudgetService } from './budget.service';

/** The spend of the last six calendar months, over mocked repositories. */
describe('BudgetService — getSpendHistoryForOwner', () => {
    const OWNER = { ownerType: BudgetOwnerType.MISSION, ownerId: 'mission-1' };
    const NOW = new Date('2026-02-15T23:30:00.000Z');

    function makeService(cap: { monthlyCapCents: number; currency: string } | null) {
        const budgets = { findGlobalForOwner: jest.fn().mockResolvedValue(cap) };
        const usage = {
            getSpendCentsForOwnerByPeriod: jest.fn().mockResolvedValue([0, 10, 20, 30, 40, 50]),
        };
        return { service: new BudgetService(budgets as never, usage as never), usage };
    }

    it('asks for six whole UTC months, over the turn of the year, and names each', async () => {
        const { service, usage } = makeService({ monthlyCapCents: 5_000, currency: 'eur' });

        const history = await service.getSpendHistoryForOwner(OWNER, NOW);

        expect(history).toEqual({
            months: [
                { month: '2025-09', spendCents: 0 },
                { month: '2025-10', spendCents: 10 },
                { month: '2025-11', spendCents: 20 },
                { month: '2025-12', spendCents: 30 },
                { month: '2026-01', spendCents: 40 },
                { month: '2026-02', spendCents: 50 },
            ],
            capCents: 5_000,
            currency: 'eur',
        });
        const [ownerType, ownerId, periods] = usage.getSpendCentsForOwnerByPeriod.mock.calls[0];
        expect([ownerType, ownerId]).toEqual(['mission', 'mission-1']);
        expect(periods[3]).toEqual({
            start: new Date('2025-12-01T00:00:00.000Z'),
            end: new Date('2026-01-01T00:00:00.000Z'),
        });
    });

    it('answers without a cap when none is set', async () => {
        const { service } = makeService(null);

        const history = await service.getSpendHistoryForOwner(OWNER, NOW);

        expect(history.capCents).toBeNull();
        expect(history.currency).toBe('usd');
    });
});
