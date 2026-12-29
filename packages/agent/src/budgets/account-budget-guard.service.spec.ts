import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import type { WorkAgentPreference } from '@src/entities/work-agent-preference.entity';
import type { PluginUsageRepository } from '@src/database/repositories/plugin-usage.repository';
import type { WorkBudgetRepository } from '@src/database/repositories/work-budget.repository';
import { AccountBudgetGuardService } from './account-budget-guard.service';
import { AccountBudgetThresholdCrossedEvent } from './account-budget-threshold-crossed.event';
import { BudgetExceededException } from './budget-exceeded.exception';
import { BudgetService } from './budget.service';

const USER_ID = 'user-marie';
const CAP_CENTS = 5_000;
const SPENT_CENTS = 5_012;

function build(settings: { capCents: string | null; allowOverage: boolean; spentCents: number }) {
    const findOne = jest.fn().mockResolvedValue({
        id: 'pref-1',
        accountWideMonthlyCapCents: settings.capCents,
        accountWideAllowOverage: settings.allowOverage,
    });
    const getTotalSpendCentsForUser = jest.fn().mockResolvedValue(settings.spentCents);
    const emit = jest.fn();
    const guard = new AccountBudgetGuardService(
        new BudgetService(
            {} as WorkBudgetRepository,
            { getTotalSpendCentsForUser } as unknown as PluginUsageRepository,
        ),
        { findOne } as unknown as Repository<WorkAgentPreference>,
        { emit } as unknown as EventEmitter2,
    );
    return { guard, findOne, getTotalSpendCentsForUser, emit };
}

describe('AccountBudgetGuardService', () => {
    it('stops an account that spent its cap and switched overage off, and names the setting', async () => {
        const { guard } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: SPENT_CENTS,
        });

        const refusal = await guard.assertCanSpend(USER_ID).catch((error: unknown) => error);

        expect(refusal).toBeInstanceOf(BudgetExceededException);
        const exception = refusal as BudgetExceededException;
        expect(exception.getStatus()).toBe(402);
        expect(exception.details).toMatchObject({
            scope: 'account',
            workId: null,
            currentSpendCents: SPENT_CENTS,
            capCents: CAP_CENTS,
        });
        expect(exception.message).toContain('monthly spending cap of $50.00 (spent $50.12)');
        expect(exception.message).toContain('/settings/work-agent#account-budgets');
    });

    it('never stops an account without a cap, and does not even add up its spend', async () => {
        const { guard, getTotalSpendCentsForUser, emit } = build({
            capCents: null,
            allowOverage: false,
            spentCents: SPENT_CENTS,
        });

        await expect(guard.assertCanSpend(USER_ID)).resolves.toBeUndefined();
        expect(getTotalSpendCentsForUser).not.toHaveBeenCalled();
        expect(emit).not.toHaveBeenCalled();
    });

    it('keeps warning, never stopping, an account that allows overage', async () => {
        const { guard, emit } = build({
            capCents: String(CAP_CENTS),
            allowOverage: true,
            spentCents: SPENT_CENTS,
        });

        await expect(guard.assertCanSpend(USER_ID)).resolves.toBeUndefined();
        expect(emit).toHaveBeenCalledWith(
            AccountBudgetThresholdCrossedEvent.EVENT_NAME,
            expect.objectContaining({ userId: USER_ID, threshold: 100, allowOverage: true }),
        );
    });

    it('lets calls through again at once when the cap is raised', async () => {
        const { guard, findOne } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: SPENT_CENTS,
        });
        await expect(guard.assertCanSpend(USER_ID)).rejects.toBeInstanceOf(BudgetExceededException);

        findOne.mockResolvedValue({
            id: 'pref-1',
            accountWideMonthlyCapCents: '10000',
            accountWideAllowOverage: false,
        });

        await expect(guard.assertCanSpend(USER_ID)).resolves.toBeUndefined();
    });

    it('reads once for a burst of calls and announces 80% once', async () => {
        const { guard, findOne, emit } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: 4_100,
        });

        await Promise.all([guard.assertCanSpend(USER_ID), guard.assertCanSpend(USER_ID)]);
        await guard.summarize(USER_ID, new Date(Date.now() + 60_000));

        expect(findOne).toHaveBeenCalledTimes(2);
        expect(emit).toHaveBeenCalledTimes(1);
        expect(emit.mock.calls[0][1]).toMatchObject({ threshold: 80 });
    });

    it('announces 80% again under a raised cap', async () => {
        const { guard, findOne, emit } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: 4_800,
        });
        await guard.assertCanSpend(USER_ID);

        findOne.mockResolvedValue({
            id: 'pref-1',
            accountWideMonthlyCapCents: '6000',
            accountWideAllowOverage: false,
        });
        await guard.summarize(USER_ID, new Date(Date.now() + 60_000));

        expect(emit.mock.calls.map(([, event]) => [event.threshold, event.capCents])).toEqual([
            [80, 5_000],
            [80, 6_000],
        ]);
    });

    it('reads every call from 80% of a hard cap on, so a burst cannot run past it', async () => {
        const { guard, getTotalSpendCentsForUser } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: 4_900,
        });
        await guard.assertCanSpend(USER_ID);

        getTotalSpendCentsForUser.mockResolvedValue(SPENT_CENTS);

        await expect(guard.assertCanSpend(USER_ID)).rejects.toBeInstanceOf(BudgetExceededException);
    });

    it('stops only the providers that charge for a call', async () => {
        const { guard } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: SPENT_CENTS,
        });
        const paid = { getPricing: () => ({ costPerCallCents: 1 }) };
        const free = { getPricing: () => ({ costPerCallCents: 0 }) };

        await expect(guard.assertCanPayFor(USER_ID, paid)).rejects.toBeInstanceOf(
            BudgetExceededException,
        );
        await expect(guard.assertCanPayFor(USER_ID, free)).resolves.toBeUndefined();
    });

    it('a price that cannot be read stops nobody but a stopped account', async () => {
        const provider = { getPricing: () => Promise.reject(new Error('no price list')) };
        const withoutCap = build({ capCents: null, allowOverage: true, spentCents: 0 });
        const stopped = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: SPENT_CENTS,
        });

        await expect(withoutCap.guard.assertCanPayFor(USER_ID, provider)).resolves.toBeUndefined();
        await expect(stopped.guard.assertCanPayFor(USER_ID, provider)).rejects.toBeInstanceOf(
            BudgetExceededException,
        );
    });

    it('lets the call through when the settings cannot be read', async () => {
        const { guard, findOne } = build({
            capCents: String(CAP_CENTS),
            allowOverage: false,
            spentCents: SPENT_CENTS,
        });
        findOne.mockRejectedValue(new Error('connection lost'));

        await expect(guard.assertCanSpend(USER_ID)).resolves.toBeUndefined();
    });
});
