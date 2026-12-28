import { Injectable, Logger } from '@nestjs/common';
import { AgentRepository, LANE_CATALOG } from '@ever-works/agent/agents';
import {
    OnboardingChecklistRepository,
    OnboardingFactsRepository,
    type OwnershipScope,
} from '@ever-works/agent/database';
import type { OnboardingChecklist } from '@ever-works/agent/entities';
import { SchedulesService } from '@ever-works/agent/schedules';
import {
    ONBOARDING_MILESTONES,
    type ChecklistContext,
    type ChecklistResponse,
    type MilestoneRecord,
    type OnboardingMilestoneKey,
} from '@ever-works/contracts/api';
import {
    OnboardingProviderCheckService,
    type ProviderCheckResult,
} from './onboarding-provider-check.service';

/** An evaluation is served again for this long (FR-38). */
export const CHECKLIST_CACHE_MS = 60 * 1000;

/** The longest one fact may keep the checklist waiting. A slower one reads as "couldn't check". */
export const CHECKLIST_FACT_BUDGET_MS = 1_000;

/** A completed checklist stops showing by itself after this long (FR-42). */
export const CHECKLIST_COMPLETED_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

const PENDING: MilestoneRecord = { status: 'pending' };
const COULD_NOT_CHECK: MilestoneRecord = { status: 'pending', unknown: true };

/** What satisfied a milestone. Null when nothing has yet. */
interface Evidence {
    readonly kind: string;
    readonly id: string | null;
}

type LiveCounts = Pick<ChecklistContext, 'openDecisions' | 'rosterAgentCount'>;
type ProviderContext = Pick<ChecklistContext, 'hasProvider' | 'providerCheckedAt'>;

const NOT_COUNTED: LiveCounts = { openDecisions: null, rosterAgentCount: null };

type Milestones = Record<OnboardingMilestoneKey, MilestoneRecord>;
type Findings = Partial<Milestones>;

/** Rejects when `work` takes longer than one fact may take. */
async function withinBudget<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooSlow = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error(`no answer within ${CHECKLIST_FACT_BUDGET_MS} ms`)),
            CHECKLIST_FACT_BUDGET_MS,
        );
    });
    try {
        return await Promise.race([work, tooSlow]);
    } finally {
        clearTimeout(timer);
    }
}

function milestonesOf(row: OnboardingChecklist): Milestones {
    const entries = ONBOARDING_MILESTONES.map((key) => [key, row.milestones?.[key] ?? PENDING]);
    return Object.fromEntries(entries) as Milestones;
}

function doneBy(evidence: Evidence, at: Date): MilestoneRecord {
    return {
        status: 'done',
        completedAt: at.toISOString(),
        evidenceKind: evidence.kind,
        evidenceId: evidence.id,
    };
}

function providerContextOf(record: MilestoneRecord): ProviderContext {
    if (record.status !== 'done') return { hasProvider: false, providerCheckedAt: null };
    return { hasProvider: true, providerCheckedAt: record.completedAt ?? null };
}

function countOf(milestones: Milestones, status: MilestoneRecord['status']): number {
    return Object.values(milestones).filter((record) => record.status === status).length;
}

function applicableCountOf(milestones: Milestones): number {
    return ONBOARDING_MILESTONES.length - countOf(milestones, 'skipped');
}

/** Skipping all five leaves nothing to complete, so it never reads as complete. */
function isComplete(milestones: Milestones): boolean {
    const applicable = applicableCountOf(milestones);
    return applicable > 0 && countOf(milestones, 'done') === applicable;
}

function isCompletedLongAgo(row: OnboardingChecklist): boolean {
    if (!row.completedAt) return false;
    return Date.now() - row.completedAt.getTime() >= CHECKLIST_COMPLETED_SHOWN_MS;
}

function isFresh(row: OnboardingChecklist): boolean {
    if (!row.evaluatedAt) return false;
    return Date.now() - row.evaluatedAt.getTime() < CHECKLIST_CACHE_MS;
}

function isPutAway(row: OnboardingChecklist): boolean {
    return Boolean(row.hiddenAt) || Boolean(row.dismissedAt) || isCompletedLongAgo(row);
}

/**
 * AW-20 P2: how far a new person got, worked out from what they really did.
 *
 * The five milestones are read from four other subsystems and from the roster
 * run on the checklist row. `pending` becomes `done` here only, never on the
 * client's word (FR-36), and never the other way. A fact that cannot be read
 * leaves its milestone pending with a "couldn't check" marker (FR-59).
 */
@Injectable()
export class OnboardingChecklistService {
    private readonly logger = new Logger(OnboardingChecklistService.name);

    constructor(
        private readonly checklists: OnboardingChecklistRepository,
        private readonly facts: OnboardingFactsRepository,
        private readonly schedules: SchedulesService,
        private readonly agents: AgentRepository,
        private readonly providerCheck: OnboardingProviderCheckService,
    ) {}

    async read(userId: string, scope: OwnershipScope): Promise<ChecklistResponse> {
        const row = await this.checklists.ensure(userId, scope.organizationId);
        return this.respond(row, scope, isFresh(row));
    }

    async skip(
        userId: string,
        scope: OwnershipScope,
        key: OnboardingMilestoneKey,
    ): Promise<ChecklistResponse> {
        const row = await this.checklists.ensure(userId, scope.organizationId);
        const milestones = milestonesOf(row);
        if (milestones[key].status === 'pending') {
            milestones[key] = { status: 'skipped' };
        }
        return this.saveAndEvaluate(row, scope, { milestones });
    }

    async unskip(
        userId: string,
        scope: OwnershipScope,
        key: OnboardingMilestoneKey,
    ): Promise<ChecklistResponse> {
        const row = await this.checklists.ensure(userId, scope.organizationId);
        const milestones = milestonesOf(row);
        if (milestones[key].status === 'skipped') {
            milestones[key] = PENDING;
        }
        return this.saveAndEvaluate(row, scope, { milestones });
    }

    async hide(userId: string, scope: OwnershipScope): Promise<ChecklistResponse> {
        const row = await this.checklists.ensure(userId, scope.organizationId);
        return this.saveAndEvaluate(row, scope, { hiddenAt: row.hiddenAt ?? new Date() });
    }

    async dismiss(userId: string, scope: OwnershipScope): Promise<ChecklistResponse> {
        const row = await this.checklists.ensure(userId, scope.organizationId);
        return this.saveAndEvaluate(row, scope, { dismissedAt: row.dismissedAt ?? new Date() });
    }

    /** Brings the card back, also one that completed long ago: its seven days start again. */
    async show(userId: string, scope: OwnershipScope): Promise<ChecklistResponse> {
        const row = await this.checklists.ensure(userId, scope.organizationId);
        return this.saveAndEvaluate(row, scope, {
            hiddenAt: null,
            dismissedAt: null,
            completedAt: isCompletedLongAgo(row) ? null : row.completedAt,
        });
    }

    private async saveAndEvaluate(
        row: OnboardingChecklist,
        scope: OwnershipScope,
        change: Parameters<OnboardingChecklistRepository['patch']>[2],
    ): Promise<ChecklistResponse> {
        const saved = await this.checklists.patch(row.userId, scope.organizationId, change);
        return this.respond(saved, scope, false);
    }

    /**
     * Only pending milestones are read, and none at all while the card is put
     * away: nobody is looking, and the provider check is a paid call.
     */
    private async evaluate(
        row: OnboardingChecklist,
        scope: OwnershipScope,
    ): Promise<OnboardingChecklist> {
        if (isPutAway(row)) return row;

        const now = new Date();
        const milestones = milestonesOf(row);
        const pending = ONBOARDING_MILESTONES.filter((key) => milestones[key].status === 'pending');
        const reads = await Promise.allSettled(
            pending.map((key) => this.readEvidence(key, row, scope)),
        );

        const findings: Findings = {};
        reads.forEach((read, index) => {
            const key = pending[index];
            if (read.status === 'rejected') {
                this.logger.warn(`Could not check the "${key}" milestone.`);
                findings[key] = COULD_NOT_CHECK;
                return;
            }
            findings[key] = read.value ? doneBy(read.value, now) : PENDING;
        });
        return this.store(row, scope, findings, now);
    }

    /**
     * Merges into the row as it is now, so a milestone the person skipped while
     * the facts were being read stays skipped.
     */
    private async store(
        row: OnboardingChecklist,
        scope: OwnershipScope,
        findings: Findings,
        evaluatedAt: Date,
    ): Promise<OnboardingChecklist> {
        const latest = (await this.checklists.find(row.userId, scope.organizationId)) ?? row;
        const milestones = milestonesOf(latest);
        for (const key of ONBOARDING_MILESTONES) {
            const finding = findings[key];
            if (finding && milestones[key].status === 'pending') milestones[key] = finding;
        }
        const completedAt = isComplete(milestones) ? (latest.completedAt ?? evaluatedAt) : null;
        return this.checklists.patch(row.userId, scope.organizationId, {
            milestones,
            completedAt,
            evaluatedAt,
        });
    }

    private readEvidence(
        key: OnboardingMilestoneKey,
        row: OnboardingChecklist,
        scope: OwnershipScope,
    ): Promise<Evidence | null> {
        switch (key) {
            case 'connectProvider':
                return this.providerEvidence(row, scope);
            case 'meetAgents':
                return Promise.resolve(this.rosterEvidence(row));
            case 'shipTask':
                return withinBudget(this.facts.findShippedTask(row.userId, scope));
            case 'resolveDecision':
                return withinBudget(this.facts.findAnsweredDecision(row.userId, scope));
            case 'scheduleJob':
                return withinBudget(this.scheduleEvidence(row.userId, scope));
        }
    }

    private async providerEvidence(
        row: OnboardingChecklist,
        scope: OwnershipScope,
    ): Promise<Evidence | null> {
        const check = this.providerCheck.check(row.userId);
        try {
            return this.connectionOf(await withinBudget(check));
        } catch (error) {
            void this.storeLateAnswer(check, row, scope);
            throw error;
        }
    }

    /** A provider that needed longer than the budget still counts once it has answered. */
    private async storeLateAnswer(
        check: Promise<ProviderCheckResult>,
        row: OnboardingChecklist,
        scope: OwnershipScope,
    ): Promise<void> {
        try {
            const result = await check;
            const evidence = this.connectionOf(result);
            if (!evidence) return;
            const connectProvider = doneBy(evidence, result.checkedAt);
            await this.store(row, scope, { connectProvider }, result.checkedAt);
        } catch {
            this.logger.warn('The AI provider check gave no answer.');
        }
    }

    private connectionOf(result: ProviderCheckResult): Evidence | null {
        if (!result.connected) return null;
        return { kind: 'connection', id: result.providerId };
    }

    private rosterEvidence(row: OnboardingChecklist): Evidence | null {
        const run = row.provisioning;
        const hasRoster = run?.state === 'ready' || run?.state === 'partial';
        if (!hasRoster || !row.rosterAcknowledgedAt) return null;
        return { kind: 'roster', id: run.runId };
    }

    private async scheduleEvidence(
        userId: string,
        scope: OwnershipScope,
    ): Promise<Evidence | null> {
        const page = await this.schedules.getPage(
            { userId, organizationId: scope.organizationId },
            { enabledOnly: true },
            null,
            1,
        );
        const first = page.items[0];
        if (first) return { kind: 'schedule', id: first.id };
        if (page.degradedSources.length > 0) {
            throw new Error('Not every kind of schedule could be read.');
        }
        return null;
    }

    private async respond(
        row: OnboardingChecklist,
        scope: OwnershipScope,
        isEvaluated: boolean,
    ): Promise<ChecklistResponse> {
        const [current, counts] = await Promise.all([
            isEvaluated ? row : this.evaluate(row, scope),
            isPutAway(row) ? NOT_COUNTED : this.liveCounts(row.userId, scope),
        ]);
        const milestones = milestonesOf(current);
        return {
            milestones,
            doneCount: countOf(milestones, 'done'),
            applicableCount: applicableCountOf(milestones),
            skippedCount: countOf(milestones, 'skipped'),
            hidden: Boolean(current.hiddenAt),
            dismissed: Boolean(current.dismissedAt) || isCompletedLongAgo(current),
            completedAt: current.completedAt?.toISOString() ?? null,
            evaluatedAt: current.evaluatedAt?.toISOString() ?? null,
            context: {
                ...counts,
                ...providerContextOf(milestones.connectProvider),
                // Agent creation carries no permission of its own today: whoever can
                // reach a workspace can create Agents in it, as on the roster routes.
                canCreateAgents: true,
            },
        };
    }

    private async liveCounts(userId: string, scope: OwnershipScope): Promise<LiveCounts> {
        const lanes = Object.keys(LANE_CATALOG);
        const [decisions, roster] = await Promise.allSettled([
            withinBudget(this.facts.countOpenDecisions(userId, scope)),
            withinBudget(this.agents.findByUserAndLanes(userId, lanes, scope)),
        ]);
        return {
            openDecisions: decisions.status === 'fulfilled' ? decisions.value : null,
            rosterAgentCount: roster.status === 'fulfilled' ? roster.value.length : null,
        };
    }
}
