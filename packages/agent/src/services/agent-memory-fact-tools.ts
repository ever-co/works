import { HttpException } from '@nestjs/common';
import { MEMORY_FACT_BODY_MAX } from '@ever-works/contracts';
import { ownershipScopeOf } from '../database/ownership-scope';
import type { Agent } from '../entities/agent.entity';
import type { TaskToolDescriptor } from '../tasks-domain/agent-task-tools';
import { scanForSecrets } from '../utils/secret-scan';
import type { MemoryFactService } from './memory-fact.service';

/** What the tool needs of `MemoryFactService`. */
export type MemoryFactToolService = Pick<MemoryFactService, 'create'>;

export interface RememberFactArgs {
    fact?: string;
    only_for_me?: boolean;
}

export interface RememberFactResult {
    proposed: true;
    id: string;
    note: string;
}

/** Codes of `MemoryFactService` whose message is written for a person at the Memory page. */
const REFUSALS_FOR_AGENT: Record<string, string> = {
    memory_fact_duplicate: 'This fact is already known or already waits for a person.',
    memory_fact_proposals_full:
        'Too many proposed facts already wait for a person. Nothing was saved.',
};

/**
 * AW-07 FR-15: an Agent proposes a fact for the Memory page.
 *
 * It lands as proposed, in the workspace of the Agent and under the name of its
 * owner. No run reads it before a person accepts it, so text an Agent picked up
 * somewhere can't make itself a rule for every later run.
 */
export function buildMemoryFactTools(args: {
    agent: Pick<Agent, 'id' | 'userId' | 'tenantId' | 'organizationId'>;
    service: MemoryFactToolService;
    runId?: string | null;
}): TaskToolDescriptor[] {
    const { agent, service } = args;
    return [
        {
            name: 'remember_fact',
            description:
                'Propose one short fact for the Memory page of this workspace, for example a decision, a preference or a limit the owner told you about. A person reads it first: it is used in later runs only once they accept it. One fact per call, written so it stands on its own. Never propose secrets, passwords, tokens or personal data.',
            parameters: {
                type: 'object',
                properties: {
                    fact: {
                        type: 'string',
                        description: `The fact, in one sentence (max ${MEMORY_FACT_BODY_MAX} characters).`,
                    },
                    only_for_me: {
                        type: 'boolean',
                        description:
                            'True when the fact only matters to you. By default every Agent of the workspace gets it.',
                    },
                },
                required: ['fact'],
            },
            invoke: async (raw) => {
                const input = (raw ?? {}) as RememberFactArgs;
                const onlyForMe = input.only_for_me === true;
                const body = typeof input.fact === 'string' ? input.fact : '';
                if (scanForSecrets(body).length > 0) {
                    return { error: 'The fact holds what looks like a secret. Nothing was saved.' };
                }
                try {
                    const fact = await service.create(
                        { userId: agent.userId, ownership: ownershipScopeOf(agent) },
                        {
                            body,
                            origin: 'agent',
                            scope: onlyForMe ? 'agent' : 'workspace',
                            agentId: onlyForMe ? agent.id : null,
                            sourceRunId: args.runId ?? null,
                            sourceAgentId: agent.id,
                        },
                    );
                    return {
                        proposed: true,
                        id: fact.id,
                        note: 'The fact waits for a person on the Memory page. It is not in use yet.',
                    };
                } catch (error) {
                    return { error: refusalForAgent(error) };
                }
            },
        } satisfies TaskToolDescriptor<RememberFactArgs, RememberFactResult>,
    ];
}

function refusalForAgent(error: unknown): string {
    if (!(error instanceof HttpException)) return 'The fact could not be saved.';
    const answer = error.getResponse() as { code?: string } | string;
    const code = typeof answer === 'string' ? undefined : answer.code;
    return (code && REFUSALS_FOR_AGENT[code]) || error.message;
}
