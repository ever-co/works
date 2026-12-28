import { Injectable, Optional } from '@nestjs/common';
import { AiFacadeService } from '@ever-works/agent/facades';
import { UserPluginRepository } from '@ever-works/agent/plugins';

/** A successful check counts for this long (AW-20 FR-37). */
export const PROVIDER_CHECK_FRESH_MS = 24 * 60 * 60 * 1000;

/**
 * A failed check is repeated after this long, or as soon as the person changes
 * a plugin. The check is a real call to the provider, so an open Home page
 * must not repeat it every minute.
 */
export const PROVIDER_CHECK_RETRY_MS = 10 * 60 * 1000;

/** A check that has not answered by now is given up, so the next read starts a new one. */
export const PROVIDER_CHECK_GIVE_UP_MS = 60 * 1000;

/** People whose last check stays in memory. The oldest entry goes first. */
const MAX_REMEMBERED_CHECKS = 1_000;

/** Never the provider's own message: it can quote a credential (FR-62). */
export interface ProviderCheckResult {
    readonly connected: boolean;
    readonly providerId: string | null;
    readonly checkedAt: Date;
}

interface RememberedCheck {
    readonly pluginsVersion: string;
    readonly startedAt: number;
    readonly running: Promise<ProviderCheckResult>;
    result: ProviderCheckResult | null;
}

/**
 * AW-20: does the AI provider this person's agents would use answer right now?
 */
@Injectable()
export class OnboardingProviderCheckService {
    private readonly checks = new Map<string, RememberedCheck>();

    constructor(
        @Optional() private readonly ai?: AiFacadeService,
        @Optional() private readonly userPlugins?: UserPluginRepository,
    ) {}

    async check(userId: string): Promise<ProviderCheckResult> {
        const pluginsVersion = await this.pluginsVersion(userId);
        const remembered = this.checks.get(userId);
        if (remembered && this.stillCounts(remembered, pluginsVersion)) {
            return remembered.running;
        }

        const check: RememberedCheck = {
            pluginsVersion,
            startedAt: Date.now(),
            running: this.run(userId),
            result: null,
        };
        this.remember(userId, check);
        try {
            check.result = await check.running;
            return check.result;
        } catch (error) {
            if (this.checks.get(userId) === check) this.checks.delete(userId);
            throw error;
        }
    }

    private async run(userId: string): Promise<ProviderCheckResult> {
        if (!this.ai) throw new Error('The AI provider check is not available.');
        const answer = await this.ai.testConnection({ userId });
        return {
            connected: answer.success,
            providerId: answer.success ? answer.provider : null,
            checkedAt: new Date(),
        };
    }

    private stillCounts(check: RememberedCheck, pluginsVersion: string): boolean {
        if (check.result === null) return Date.now() - check.startedAt < PROVIDER_CHECK_GIVE_UP_MS;
        if (check.pluginsVersion !== pluginsVersion) return false;
        const age = Date.now() - check.result.checkedAt.getTime();
        const lifetime = check.result.connected ? PROVIDER_CHECK_FRESH_MS : PROVIDER_CHECK_RETRY_MS;
        return age < lifetime;
    }

    /** Changes whenever the person installs, removes, switches or edits a plugin. */
    private async pluginsVersion(userId: string): Promise<string> {
        const rows = (await this.userPlugins?.findByUser(userId)) ?? [];
        const stamps = rows.map((row) => `${row.pluginId}:${row.updatedAt.getTime()}`);
        return stamps.sort().join('|');
    }

    private remember(userId: string, check: RememberedCheck): void {
        this.checks.delete(userId);
        this.checks.set(userId, check);
        if (this.checks.size <= MAX_REMEMBERED_CHECKS) return;
        const oldest = this.checks.keys().next().value;
        if (oldest !== undefined) this.checks.delete(oldest);
    }
}
