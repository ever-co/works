import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    isActionCategory,
    isHeldActionTool,
    type HeldActionProblem,
    type LadderedActionCategory,
    type ResolvedLadder,
} from '@ever-works/contracts';
import { IsNull, LessThan, Like, MoreThan, Repository } from 'typeorm';
import { AgentActionProposal } from '../entities/agent-action-proposal.entity';
import { Agent } from '../entities/agent.entity';
import { INBOX_PRODUCER, type InboxProducer } from '../inbox/inbox-producer.port';
import { AutonomyGrantService } from '../safety/autonomy-grant.service';
import { payloadDigest } from '../safety/payload-digest';
import { ladderEntry } from '../safety/trust-ladder';
import { redactSecrets } from '../utils/secret-scan';
import { AgentApprovalsService } from './agent-approvals.service';
import { HeldActionCheckService } from './held-action-check.service';
import {
    buildHeldToolCallPayload,
    heldActionExpiry,
    heldActionSubjectKey,
    heldActionTitle,
    heldActionType,
    isOverdueHeldAction,
    needsHeldActionReminder,
    type HoldActionInput,
} from './held-action';

const ERROR_MAX = 500;
const SWEEP_BATCH = 200;
const MINUTE_MS = 60_000;

/** An approval normally starts within a second; after this time its server is gone. */
const LEFT_APPROVED_MS = 5 * MINUTE_MS;

/** No message and no commit takes this long. */
const LEFT_RUNNING_MS = 60 * MINUTE_MS;

export interface HeldAction {
    decisionId: string;
    expiresAt: Date;
}

export type HeldActionDrop = 'expired' | 'discarded';

export interface HeldActionSweep {
    expired: number;
    discarded: number;
    reminded: number;
}

/** The levels of each Agent, read once for all its rows in one pass. */
type LadderReads = Map<string, Promise<ResolvedLadder | null>>;

/** What the person reads when an action they were asked about is dropped without them. */
const DROP_NOTICES: Readonly<Record<HeldActionDrop, { title: string; body: string }>> = {
    expired: {
        title: 'A stopped action was dropped',
        body: 'Nobody decided about it within 14 days, so it was dropped and nothing happened. The Agent can ask again.',
    },
    discarded: {
        title: 'A stopped action was dropped',
        body: 'This kind of work is switched off now, so the action was dropped and nothing happened. The level is set in Settings, Safety.',
    },
};

/**
 * AW-24 T25: keeps the actions the trust ladder stopped, each with its decision in My Decisions,
 * and records what became of them. Every change of state is one compare-and-set, so two approvals
 * or a repeated worker carry an action out once at most (FR-23).
 */
@Injectable()
export class HeldActionService {
    private readonly logger = new Logger(HeldActionService.name);

    constructor(
        @InjectRepository(AgentActionProposal)
        private readonly proposals: Repository<AgentActionProposal>,
        @InjectRepository(Agent)
        private readonly agents: Repository<Agent>,
        private readonly approvals: AgentApprovalsService,
        private readonly ladder: AutonomyGrantService,
        private readonly check: HeldActionCheckService,
        @Optional() @Inject(INBOX_PRODUCER) private readonly inbox?: InboxProducer,
    ) {}

    /** Null when the call can't be kept; it is stopped all the same. */
    async hold(input: HoldActionInput, now: Date = new Date()): Promise<HeldAction | null> {
        if (!isHeldActionTool(input.tool) || !buildHeldToolCallPayload(input)) return null;
        const { userId, agentId, tool } = input;
        const facts = await this.check.factsOf({
            userId,
            agentId,
            tool,
            args: input.args as Record<string, unknown>,
        });
        const payload = buildHeldToolCallPayload({ ...input, facts });
        if (!payload) return null;
        const actionType = heldActionType(payload.tool);
        const key = heldActionSubjectKey(input.agentId, payload);
        const waiting = await this.findWaiting(input.userId, key);
        if (waiting) return waiting;
        try {
            const decided = await this.approvals.findBySubjectKey(input.userId, actionType, key);
            const proposal = await this.approvals.createProposal(input.userId, {
                agentId: input.agentId,
                actionType,
                title: heldActionTitle(payload),
                runId: input.runId,
                payload,
                humanDecisionRequired: true,
                // The key is unique: the same action asked for again after a decision gets its own.
                subjectKey: decided ? `${key}:${now.getTime()}` : key,
                held: {
                    category: isActionCategory(input.category) ? input.category : null,
                    railId: input.railId,
                    rung: input.rung,
                    payloadDigest: payloadDigest(payload),
                    expiresAt: heldActionExpiry(now),
                },
            });
            if (proposal.status !== 'pending') return null;
            return { decisionId: proposal.id, expiresAt: heldActionExpiry(now) };
        } catch (error) {
            // The same call of a second worker got there first.
            const other = await this.findWaiting(input.userId, key).catch(() => null);
            if (other) return other;
            this.logger.warn(
                `Stopped ${payload.tool} of Agent ${input.agentId} could not be kept: ${messageOf(error)}`,
            );
            return null;
        }
    }

    findById(id: string): Promise<AgentActionProposal | null> {
        return this.proposals.findOne({ where: { id } });
    }

    /** True for exactly one caller, which carries the action out (FR-23). */
    async claim(id: string): Promise<boolean> {
        const result = await this.proposals.update(
            { id, status: 'approved', decidedVia: 'user', executionState: 'pending' },
            { executionState: 'executing', updatedAt: new Date() },
        );
        return (result.affected ?? 0) > 0;
    }

    async markExecuted(id: string, now: Date = new Date()): Promise<void> {
        await this.proposals.update(
            { id, executionState: 'executing' },
            { executionState: 'executed', executedAt: now, executionError: null, updatedAt: now },
        );
    }

    /** `reason`: one of our codes, or the sentence of the receiving service. */
    async markFailed(
        id: string,
        reason: HeldActionProblem | string,
        now: Date = new Date(),
    ): Promise<string> {
        const executionError = redactSecrets(reason).cleaned.slice(0, ERROR_MAX);
        await this.proposals.update(
            { id, executionState: 'executing' },
            { executionState: 'failed', executionError, updatedAt: now },
        );
        return executionError;
    }

    /**
     * FR-27: a kind of work was switched off, so what waits of that kind is dropped. Raising a
     * level releases nothing.
     */
    async discardSwitchedOff(userId: string): Promise<number> {
        const waiting = await this.proposals.find({
            where: { userId, status: 'pending', executionState: 'pending' },
        });
        const ladders: LadderReads = new Map();
        let dropped = 0;
        for (const row of waiting) {
            const isOff = await this.isSwitchedOff(row, ladders);
            if (isOff && (await this.drop(row, 'discarded'))) dropped += 1;
        }
        return dropped;
    }

    /**
     * FR-25 and FR-27, for every person: ends what waited too long or was switched off, and reminds
     * once. Every step is a compare-and-set, so a pass that overlaps another repeats nothing.
     */
    async sweepWaiting(now: Date = new Date()): Promise<HeldActionSweep> {
        const done: HeldActionSweep = { expired: 0, discarded: 0, reminded: 0 };
        const ladders: LadderReads = new Map();
        let rows = await this.findWaitingAfter(null);
        while (rows.length > 0) {
            for (const row of rows) {
                const step = await this.sweepOne(row, now, ladders);
                if (step) done[step] += 1;
            }
            const isLastPage = rows.length < SWEEP_BATCH;
            rows = isLastPage ? [] : await this.findWaitingAfter(rows[rows.length - 1].id);
        }
        return done;
    }

    private findWaitingAfter(id: string | null): Promise<AgentActionProposal[]> {
        return this.proposals.find({
            where: {
                status: 'pending',
                executionState: 'pending',
                ...(id ? { id: MoreThan(id) } : {}),
            },
            order: { id: 'ASC' },
            take: SWEEP_BATCH,
        });
    }

    /** One row that fails is left for the next pass. */
    private async sweepOne(
        row: AgentActionProposal,
        now: Date,
        ladders: LadderReads,
    ): Promise<keyof HeldActionSweep | null> {
        try {
            if (isOverdueHeldAction(row, now)) {
                return (await this.drop(row, 'expired', now)) ? 'expired' : null;
            }
            if (await this.isSwitchedOff(row, ladders)) {
                return (await this.drop(row, 'discarded', now)) ? 'discarded' : null;
            }
            if (!needsHeldActionReminder(row, now)) return null;
            return (await this.remind(row, now)) ? 'reminded' : null;
        } catch (error) {
            this.logger.warn(`Stopped action ${row.id} was not looked at: ${messageOf(error)}`);
            return null;
        }
    }

    private async remind(row: AgentActionProposal, now: Date): Promise<boolean> {
        const result = await this.proposals.update(
            { id: row.id, status: 'pending', executionState: 'pending', remindedAt: IsNull() },
            { remindedAt: now, updatedAt: now },
        );
        if ((result.affected ?? 0) === 0) return false;
        const lastDay = row.expiresAt?.toISOString().slice(0, 10);
        await this.inbox?.proposalReminder?.(row.id, {
            title: `Still waiting for your answer: ${row.title}`,
            message: `Without an answer it is dropped on ${lastDay} and nothing happens.`,
        });
        return true;
    }

    /** Approved, but the server stopped before anything began. */
    async findLeftApproved(now: Date = new Date()): Promise<AgentActionProposal[]> {
        return this.proposals.find({
            where: {
                status: 'approved',
                decidedVia: 'user',
                executionState: 'pending',
                decidedAt: LessThan(new Date(now.getTime() - LEFT_APPROVED_MS)),
            },
            take: SWEEP_BATCH,
        });
    }

    /** Begun, but never finished: nobody can tell whether it was done. */
    async findLeftRunning(now: Date = new Date()): Promise<AgentActionProposal[]> {
        return this.proposals.find({
            where: {
                executionState: 'executing',
                updatedAt: LessThan(new Date(now.getTime() - LEFT_RUNNING_MS)),
            },
            take: SWEEP_BATCH,
        });
    }

    /** An unreadable level switches nothing off here; the approval asks again. */
    async isSwitchedOff(
        row: Pick<AgentActionProposal, 'id' | 'userId' | 'agentId' | 'category'>,
        ladders: LadderReads = new Map(),
    ): Promise<boolean> {
        if (!row.category) return false;
        try {
            const ladder = await this.ladderOf(row, ladders);
            if (!ladder) return false;
            const entry = ladderEntry(ladder, row.category as LadderedActionCategory);
            return entry?.enforced === true && entry.rung === 'off';
        } catch (error) {
            this.logger.warn(`Level of stopped action ${row.id} unreadable: ${messageOf(error)}`);
            return false;
        }
    }

    private ladderOf(
        row: Pick<AgentActionProposal, 'userId' | 'agentId'>,
        ladders: LadderReads,
    ): Promise<ResolvedLadder | null> {
        const key = `${row.userId}:${row.agentId}`;
        const known = ladders.get(key);
        if (known) return known;
        const read = this.readLadder(row.userId, row.agentId);
        ladders.set(key, read);
        return read;
    }

    /** Null when the Agent is gone. */
    private async readLadder(userId: string, agentId: string): Promise<ResolvedLadder | null> {
        const agent = await this.agents.findOne({ where: { id: agentId, userId } });
        if (!agent) return null;
        return this.ladder.resolve(userId, {
            workspaceScopeId: agent.organizationId ?? agent.tenantId ?? userId,
            agentId: agent.id,
        });
    }

    /** False when a person decided in the same moment. */
    async drop(
        row: Pick<AgentActionProposal, 'id' | 'userId' | 'agentId' | 'title'>,
        how: HeldActionDrop,
        now: Date = new Date(),
    ): Promise<boolean> {
        const result = await this.proposals.update(
            { id: row.id, status: 'pending', executionState: 'pending' },
            {
                status: 'rejected',
                decidedAt: now,
                decidedVia: 'guardrail',
                executionState: how,
                updatedAt: now,
            },
        );
        if ((result.affected ?? 0) === 0) return false;
        await this.tellDropped(row, how);
        return true;
    }

    private async tellDropped(
        row: Pick<AgentActionProposal, 'id' | 'userId' | 'agentId' | 'title'>,
        how: HeldActionDrop,
    ): Promise<void> {
        if (!this.inbox) return;
        const { title, body } = DROP_NOTICES[how];
        try {
            await this.inbox.proposalDropped?.(row.id);
            await this.inbox.notice(row.userId, {
                title,
                body: `${row.title}\n\n${body}`,
                agentId: row.agentId,
            });
        } catch (error) {
            this.logger.warn(`Dropped action ${row.id}: notice failed: ${messageOf(error)}`);
        }
    }

    private async findWaiting(userId: string, key: string): Promise<HeldAction | null> {
        const row = await this.proposals.findOne({
            where: {
                userId,
                status: 'pending',
                executionState: 'pending',
                subjectKey: Like(`${key}%`),
            },
        });
        if (!row?.expiresAt) return null;
        return { decisionId: row.id, expiresAt: row.expiresAt };
    }
}

function messageOf(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
}
