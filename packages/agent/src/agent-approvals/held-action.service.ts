import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    isActionCategory,
    isHeldActionTool,
    type HeldActionProblem,
    type LadderedActionCategory,
    type ResolvedLadder,
} from '@ever-works/contracts';
import { Like, Repository } from 'typeorm';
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
    type HoldActionInput,
} from './held-action';

const ERROR_MAX = 500;

export interface HeldAction {
    decisionId: string;
    expiresAt: Date;
}

export type HeldActionDrop = 'expired' | 'discarded';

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
