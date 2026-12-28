import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { PluginPricing } from '@ever-works/plugin';
import { Repository } from 'typeorm';
import { WorkAgentPreference } from '@src/entities/work-agent-preference.entity';
import { toAccountWideBudgetPrefs, type AccountWideBudgetPrefs } from './account-wide-budget-prefs';
import {
    AccountBudgetThresholdCrossedEvent,
    type AccountBudgetThreshold,
} from './account-budget-threshold-crossed.event';
import { BudgetExceededException } from './budget-exceeded.exception';
import { BudgetService, type UserBudgetSummary } from './budget.service';

/** How long one read lets further calls of the same account through. */
const PASS_TTL_MS = 5_000;
/** Accounts remembered at once; past it the oldest answers are read again. */
const MAX_REMEMBERED_ACCOUNTS = 2_000;

/** The part of a provider plugin that says what one call to it costs. */
export interface PricedProvider {
    getPricing?(): PluginPricing | Promise<PluginPricing>;
}

interface RememberedAnswer {
    readonly summary: Promise<UserBudgetSummary | null>;
    readonly expiresAtMs: number;
}

/**
 * The stop behind the account-wide monthly cap (Settings, Work Agent,
 * Account-wide budgets): once an account that switched overage off has spent its
 * cap, no further paid call starts for it, whether or not the call belongs to a
 * Work. An account without a cap, or with overage allowed, is never stopped.
 *
 * Only an answer that is far from a stop is remembered. From 80% of a hard cap on,
 * every call reads the spend, so a burst cannot run past the cap on an old answer,
 * and raising the cap works on the very next call.
 */
@Injectable()
export class AccountBudgetGuardService {
    private readonly logger = new Logger(AccountBudgetGuardService.name);
    private readonly answers = new Map<string, RememberedAnswer>();
    private readonly announced = new Map<string, string>();

    constructor(
        private readonly budgetService: BudgetService,
        @InjectRepository(WorkAgentPreference)
        private readonly preferences: Repository<WorkAgentPreference>,
        @Optional() private readonly eventEmitter?: EventEmitter2,
    ) {}

    /** Throws `BudgetExceededException` (scope `account`) when the account is stopped. */
    async assertCanSpend(userId: string): Promise<void> {
        const summary = await this.summarize(userId);
        if (!summary?.blocked) return;
        throw toAccountBudgetExceeded(summary);
    }

    /**
     * The same stop for a provider billed per call. One that charges nothing adds
     * nothing to the spend, so it keeps answering for a stopped account. One whose
     * price cannot be read counts as charging, and only a stopped account notices.
     */
    async assertCanPayFor(userId: string, provider: PricedProvider): Promise<void> {
        const charges = await this.chargesPerCall(provider);
        if (!charges) return;
        await this.assertCanSpend(userId);
    }

    private async chargesPerCall(provider: PricedProvider): Promise<boolean> {
        try {
            const pricing = await provider.getPricing?.();
            const costCents = pricing?.costPerCallCents ?? 0;
            return costCents > 0;
        } catch (error) {
            this.logger.warn(`Could not read the price of a provider: ${describe(error)}`);
            return true;
        }
    }

    /** This month's spend against the account's cap, or `null` when it has no cap. */
    async summarize(userId: string, now: Date = new Date()): Promise<UserBudgetSummary | null> {
        const remembered = this.answers.get(userId);
        const isFresh = remembered !== undefined && remembered.expiresAtMs > now.getTime();
        const summary = isFresh ? remembered.summary : this.readAndRemember(userId, now);
        return summary;
    }

    private readAndRemember(userId: string, now: Date): Promise<UserBudgetSummary | null> {
        const summary = this.read(userId, now);
        this.forgetOldest(this.answers);
        const answer: RememberedAnswer = { summary, expiresAtMs: now.getTime() + PASS_TTL_MS };
        this.answers.set(userId, answer);
        const forget = () => {
            const isStillThisAnswer = this.answers.get(userId) === answer;
            if (isStillThisAnswer) this.answers.delete(userId);
        };
        summary.then((result) => {
            if (result && isNearHardStop(result)) forget();
        }, forget);
        return summary;
    }

    private async read(userId: string, now: Date): Promise<UserBudgetSummary | null> {
        const prefs = await this.readPreferences(userId);
        if (!prefs || prefs.capCents === null) return null;
        const summary = await this.readSpend(userId, prefs, now);
        if (summary) this.announceThreshold(summary);
        return summary;
    }

    /** A cap that forbids overage never lets a call through unread; a warning-only cap does. */
    private async readSpend(
        userId: string,
        prefs: AccountWideBudgetPrefs,
        now: Date,
    ): Promise<UserBudgetSummary | null> {
        try {
            return await this.budgetService.summarizeForUser(userId, prefs, now);
        } catch (error) {
            if (!prefs.allowOverage) throw error;
            this.logger.warn(
                `Could not read this month's spend of user ${userId}: ${describe(error)}`,
            );
            return null;
        }
    }

    /**
     * Unreadable settings let the call through: nearly every account has no cap,
     * and none of them may be stopped because this one read failed.
     */
    private async readPreferences(userId: string): Promise<AccountWideBudgetPrefs | null> {
        try {
            const row = await this.preferences.findOne({
                where: { userId },
                select: {
                    id: true,
                    accountWideMonthlyCapCents: true,
                    accountWideAllowOverage: true,
                },
            });
            if (!row) return null;
            return toAccountWideBudgetPrefs({
                accountWideMonthlyCapCents: row.accountWideMonthlyCapCents ?? null,
                accountWideAllowOverage: row.accountWideAllowOverage,
            });
        } catch (error) {
            this.logger.warn(
                `Could not read the account-wide cap of user ${userId}; the call goes on: ${describe(error)}`,
            );
            return null;
        }
    }

    private announceThreshold(summary: UserBudgetSummary): void {
        const threshold = crossedThreshold(summary);
        if (!threshold || !this.eventEmitter || summary.capCents === null) return;

        const announcement = `${summary.periodStart}:${threshold}:${summary.capCents}`;
        if (this.announced.get(summary.userId) === announcement) return;
        this.forgetOldest(this.announced);
        this.announced.set(summary.userId, announcement);

        this.eventEmitter.emit(
            AccountBudgetThresholdCrossedEvent.EVENT_NAME,
            new AccountBudgetThresholdCrossedEvent(
                summary.userId,
                threshold,
                summary.currentSpendCents,
                summary.capCents,
                summary.currency,
                summary.allowOverage,
                new Date(summary.periodStart),
            ),
        );
    }

    private forgetOldest(entries: Map<string, unknown>): void {
        if (entries.size < MAX_REMEMBERED_ACCOUNTS) return;
        const oldest = entries.keys().next();
        if (!oldest.done) entries.delete(oldest.value);
    }
}

export function toAccountBudgetExceeded(summary: UserBudgetSummary): BudgetExceededException {
    return new BudgetExceededException({
        workId: null,
        scope: 'account',
        currentSpendCents: summary.currentSpendCents,
        capCents: summary.capCents ?? 0,
        currency: summary.currency,
        resetsAt: summary.periodEnd,
    });
}

function crossedThreshold(summary: UserBudgetSummary): AccountBudgetThreshold | null {
    if (summary.blocked) return 100;
    if (summary.percentUsed === null) return null;
    if (summary.percentUsed >= 100) return 100;
    if (summary.percentUsed >= 80) return 80;
    return null;
}

function isNearHardStop(summary: UserBudgetSummary): boolean {
    if (summary.allowOverage) return false;
    return crossedThreshold(summary) !== null;
}

function describe(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
