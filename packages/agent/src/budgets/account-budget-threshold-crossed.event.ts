/** Share of the account-wide monthly cap at which its owner is told, in percent. */
export type AccountBudgetThreshold = 80 | 100;

/**
 * An account's spend this month reached a share of its own monthly cap
 * (Settings, Work Agent, Account-wide budgets).
 *
 * May be emitted more than once for the same month: every API replica checks on
 * its own. A handler writes one notice per account, threshold and `periodStart`.
 */
export class AccountBudgetThresholdCrossedEvent {
    static readonly EVENT_NAME = 'account-budget.threshold-crossed';

    constructor(
        public readonly userId: string,
        public readonly threshold: AccountBudgetThreshold,
        public readonly currentSpendCents: number,
        public readonly capCents: number,
        public readonly currency: string,
        public readonly allowOverage: boolean,
        public readonly periodStart: Date,
    ) {}
}
