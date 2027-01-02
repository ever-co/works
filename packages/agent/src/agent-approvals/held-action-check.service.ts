import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import {
    HELD_ACTION_CHANGED_CODE,
    heldActionChange,
    type HeldActionTool,
} from '@ever-works/contracts';
import { Repository } from 'typeorm';
import { AGENT_GIT_FACADE, type AgentGitFacade } from '../agents/agent-git-facade';
import type { AgentActionProposal } from '../entities/agent-action-proposal.entity';
import { Agent } from '../entities/agent.entity';
import { getOptionalProvider } from '../utils/optional-provider.util';
import { isHeldToolCallPayload, type HeldActionFacts } from './held-action';

/** A slow Git provider must hold up neither a run nor an approval. */
const READ_TIMEOUT_MS = 5_000;

/** The person has to look again: what the action was written for changed since (FR-26). */
export class HeldActionChangedException extends ConflictException {
    constructor(readonly staleReason: string) {
        super({
            statusCode: 409,
            code: HELD_ACTION_CHANGED_CODE,
            staleReason,
            message:
                'This has changed since. Look at the decision again and confirm it with `confirmedChange`.',
        });
    }
}

/** Its last day is over: nobody can approve it any more (FR-25). */
export class HeldActionOverdueException extends ConflictException {
    constructor() {
        super('Nobody decided about this in time, so it is dropped. Ask the Agent again.');
    }
}

interface ActionTarget {
    userId: string;
    agentId: string;
    tool: HeldActionTool;
    args: Record<string, unknown>;
}

function branchOf({ tool, args }: Pick<ActionTarget, 'tool' | 'args'>): string | null {
    const branches: Partial<Record<HeldActionTool, unknown>> = {
        commitToRepo: args.branch,
        openPullRequest: args.head,
    };
    const branch = branches[tool];
    if (typeof branch !== 'string' || !branch.trim()) return null;
    return branch.trim();
}

/** AW-24 T25: what a stopped action was written for, and whether that is still so. */
@Injectable()
export class HeldActionCheckService {
    private readonly logger = new Logger(HeldActionCheckService.name);

    constructor(
        @InjectRepository(Agent)
        private readonly agents: Repository<Agent>,
        // The Git adapter is bound by the API next to services that decide proposals themselves,
        // so it is looked up when it is needed instead of being injected.
        private readonly moduleRef: ModuleRef,
    ) {}

    async factsOf(target: ActionTarget): Promise<HeldActionFacts> {
        const branchHead = await this.branchHead(target);
        if (branchHead === undefined) return {};
        return { branchHead };
    }

    /** What changed since the action was stopped; null when nothing did or nobody can tell. */
    async changeSince(
        row: Pick<AgentActionProposal, 'userId' | 'agentId' | 'payload'>,
    ): Promise<string | null> {
        const { payload } = row;
        if (!isHeldToolCallPayload(payload)) return null;
        const before = payload.facts?.branchHead;
        if (before === undefined) return null;
        const now = await this.branchHead({
            userId: row.userId,
            agentId: row.agentId,
            tool: payload.tool,
            args: payload.args,
        });
        if (now === undefined || now === before) return null;
        return heldActionChange('branchMoved', now ?? 'gone');
    }

    /** `null`: there is no such branch. `undefined`: not about a branch, or it could not be read. */
    private async branchHead(target: ActionTarget): Promise<string | null | undefined> {
        const branch = branchOf(target);
        if (!branch) return undefined;
        try {
            const git = getOptionalProvider<AgentGitFacade>(this.moduleRef, AGENT_GIT_FACADE);
            if (!git?.branchHead) return undefined;
            const agent = await this.agents.findOne({
                where: { id: target.agentId, userId: target.userId },
            });
            if (!agent?.workId) return undefined;
            const { userId } = target;
            const read = git.branchHead({ userId, workId: agent.workId, branch });
            return await within(read, READ_TIMEOUT_MS);
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Branch "${branch}" of a stopped action unreadable: ${reason}`);
            return undefined;
        }
    }
}

async function within<T>(read: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('no answer in time')), timeoutMs);
    });
    try {
        return await Promise.race([read, timeout]);
    } finally {
        clearTimeout(timer);
    }
}
