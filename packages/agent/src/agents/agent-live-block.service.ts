import { Injectable, Logger, Optional } from '@nestjs/common';
import { effectiveModelAccountHealth, type ModelAccountHealth } from '@ever-works/contracts';
import { AccountBudgetGuardService } from '../budgets/account-budget-guard.service';
import { AgentBudgetRepository } from '../database/repositories/agent-budget.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import {
    ModelAccountRepository,
    type ModelAccountHealthRow,
} from '../database/repositories/model-account.repository';
import { PluginUsageRepository } from '../database/repositories/plugin-usage.repository';
import type { AgentBudget } from '../entities/agent-budget.entity';
import type { AgentLiveBlock } from './agent-status-reason';
import { getCurrentPeriodStart, getNextPeriodStart } from './budget-period';

const NOT_WORKING: ReadonlySet<ModelAccountHealth> = new Set<ModelAccountHealth>([
    'invalid',
    'expired',
]);

/**
 * What refuses every run of an Agent right now although nobody paused it: a cap
 * that is used up, or an AI account the provider refuses.
 *
 * Worked out per request from the numbers `AgentRunService` refuses a run with,
 * and stored nowhere: a new month, a raised cap or a replaced key needs nobody
 * to clear anything. For a page of Agents it takes one query per question.
 *
 * A read that fails claims nothing about the Agent.
 */
@Injectable()
export class AgentLiveBlockService {
    private readonly logger = new Logger(AgentLiveBlockService.name);

    constructor(
        private readonly budgets: AgentBudgetRepository,
        private readonly usage: PluginUsageRepository,
        private readonly runs: AgentRunRepository,
        private readonly modelAccounts: ModelAccountRepository,
        @Optional() private readonly accountBudget?: AccountBudgetGuardService,
    ) {}

    /** By Agent id; an Agent that may run is absent. All of them belong to `userId`. */
    async findForAgents(
        userId: string,
        agentIds: readonly string[],
        now: Date = new Date(),
    ): Promise<Map<string, AgentLiveBlock>> {
        const blocks = new Map<string, AgentLiveBlock>();
        if (agentIds.length === 0) return blocks;

        const isAccountAtItsCap = await this.attempt(
            async () => (await this.accountBudget?.summarize(userId, now))?.blocked ?? false,
            false,
        );
        if (isAccountAtItsCap) {
            for (const agentId of agentIds) blocks.set(agentId, { kind: 'cap', scope: 'account' });
            return blocks;
        }

        const [atTheirCap, refusedAccounts] = await Promise.all([
            this.attempt(() => this.findAtTheirCap(userId, agentIds, now), []),
            this.attempt(
                () => this.findRefusedAccounts(agentIds, now),
                new Map<string, ModelAccountHealthRow>(),
            ),
        ]);
        for (const [agentId, account] of refusedAccounts) {
            blocks.set(agentId, {
                kind: 'credential',
                accountId: account.id,
                accountLabel: account.label,
            });
        }
        // A run at the cap is refused before it calls a model, so the cap is the reason to name.
        for (const agentId of atTheirCap) blocks.set(agentId, { kind: 'cap', scope: 'agent' });
        return blocks;
    }

    private async findAtTheirCap(
        userId: string,
        agentIds: readonly string[],
        now: Date,
    ): Promise<string[]> {
        const budgets = await this.budgets.findByAgentIds(agentIds);
        const groups = groupByPeriod(budgets);
        const atTheirCap = await Promise.all(
            groups.map((group) => this.findAtTheirCapInPeriod(userId, group, now)),
        );
        return atTheirCap.flat();
    }

    /** All budgets of `group` share their period and their currency. */
    private async findAtTheirCapInPeriod(
        userId: string,
        group: readonly AgentBudget[],
        now: Date,
    ): Promise<string[]> {
        const { intervalUnit, currency } = group[0];
        const spentByAgent = await this.usage.getTotalSpendCentsForAgents(
            userId,
            group.map((budget) => budget.agentId),
            getCurrentPeriodStart(intervalUnit, now),
            getNextPeriodStart(intervalUnit, now),
            currency ?? 'usd',
        );
        const atTheirCap = group.filter((budget) => {
            const spentCents = spentByAgent.get(budget.agentId) ?? 0;
            return spentCents >= budget.capCents;
        });
        return atTheirCap.map((budget) => budget.agentId);
    }

    /**
     * The refused AI account of every Agent whose last run failed on one. The
     * failed run itself names no account, so it is the one that answered the
     * Agent last. An Agent that went on with another account has a last run
     * that did not fail.
     */
    private async findRefusedAccounts(
        agentIds: readonly string[],
        now: Date,
    ): Promise<Map<string, ModelAccountHealthRow>> {
        const lastRuns = await this.runs.findLatestEndedForAgents(agentIds);
        const failing = agentIds.filter((agentId) => lastRuns.get(agentId)?.status === 'failed');
        const refusedByAgent = new Map<string, ModelAccountHealthRow>();
        if (failing.length === 0) return refusedByAgent;

        const accountIds = await this.runs.findLastModelAccountForAgents(failing);
        const accounts = await this.modelAccounts.findHealthByIds([...accountIds.values()]);
        const refused = new Map(
            accounts
                .filter((account) => isRefused(account, now))
                .map((account) => [account.id, account]),
        );
        for (const [agentId, accountId] of accountIds) {
            const account = refused.get(accountId);
            if (account) refusedByAgent.set(agentId, account);
        }
        return refusedByAgent;
    }

    private async attempt<T>(read: () => Promise<T>, fallback: T): Promise<T> {
        try {
            return await read();
        } catch (err) {
            this.logger.warn(`Agent live block: a read failed, nothing is claimed: ${err}`);
            return fallback;
        }
    }
}

function isRefused(account: ModelAccountHealthRow, now: Date): boolean {
    const health = effectiveModelAccountHealth(
        {
            health: account.health,
            enabled: account.enabled,
            credentialExpiresAt: account.credentialExpiresAt ?? null,
        },
        now,
    );
    return NOT_WORKING.has(health);
}

/** Budgets with the same period and currency, so each group is one sum. */
function groupByPeriod(budgets: readonly AgentBudget[]): AgentBudget[][] {
    const groups = new Map<string, AgentBudget[]>();
    for (const budget of budgets) {
        const hasNoCap = budget.intervalUnit === 'unlimited' || budget.capCents === null;
        if (hasNoCap) continue;
        const key = `${budget.intervalUnit}:${budget.currency}`;
        const group = groups.get(key) ?? [];
        group.push(budget);
        groups.set(key, group);
    }
    return [...groups.values()];
}
