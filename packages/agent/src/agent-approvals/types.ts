import type { ActionCategory, ProposalExecutionState } from '@ever-works/contracts';
import type {
    AgentActionProposal,
    AgentActionProposalActionType,
    AgentActionProposalDecidedVia,
    AgentActionProposalPayload,
    AgentActionProposalStatus,
    AgentActionRiskFlag,
} from '../entities/agent-action-proposal.entity';

/**
 * Wire-format projection of `AgentActionProposal` returned by
 * `AgentApprovalsService`. Dates serialize to ISO strings on the wire
 * (NestJS `JSON.stringify` default) — the web client declares them as
 * strings, same posture as `AgentDto`.
 */
export interface AgentActionProposalDto {
    id: string;
    userId: string;
    agentId: string;
    runId: string | null;
    actionType: AgentActionProposalActionType;
    title: string;
    payload: AgentActionProposalPayload;
    riskFlags: AgentActionRiskFlag[];
    /**
     * Merge approval (slice AE) — the canonical subject an approved
     * `merge_pull_request` row is consumed by. NULL for every other type.
     * On the wire so the queue UI can tell two merge proposals for the
     * same Task apart by the commit they name.
     */
    subjectKey: string | null;
    status: AgentActionProposalStatus;
    decidedById: string | null;
    decidedAt: Date | null;
    decidedVia: AgentActionProposalDecidedVia | null;
    /** An action the trust ladder stopped: what became of it. `not_required` for every other row. */
    executionState: ProposalExecutionState;
    executedAt: Date | null;
    /** A `HeldActionProblem`, or the sentence of the receiving service. */
    executionError: string | null;
    expiresAt: Date | null;
    remindedAt: Date | null;
    /** What changed since it was stopped, as its person was last told. */
    staleReason: string | null;
    category: ActionCategory | null;
    rung: string | null;
    tenantId: string | null;
    organizationId: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export function toAgentActionProposalDto(row: AgentActionProposal): AgentActionProposalDto {
    return {
        id: row.id,
        userId: row.userId,
        agentId: row.agentId,
        runId: row.runId ?? null,
        actionType: row.actionType,
        title: row.title,
        payload: row.payload ?? {},
        riskFlags: row.riskFlags ?? [],
        subjectKey: row.subjectKey ?? null,
        status: row.status,
        decidedById: row.decidedById ?? null,
        decidedAt: row.decidedAt ?? null,
        decidedVia: row.decidedVia ?? null,
        executionState: row.executionState ?? 'not_required',
        executedAt: row.executedAt ?? null,
        executionError: row.executionError ?? null,
        expiresAt: row.expiresAt ?? null,
        remindedAt: row.remindedAt ?? null,
        staleReason: row.staleReason ?? null,
        category: row.category ?? null,
        rung: row.rung ?? null,
        tenantId: row.tenantId ?? null,
        organizationId: row.organizationId ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}
