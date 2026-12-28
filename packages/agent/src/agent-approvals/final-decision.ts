import type { AgentActionProposal } from '../entities/agent-action-proposal.entity';

/**
 * Whether a decision on a proposal set off something that cannot be called
 * back, so the owner can no longer withdraw it.
 *
 *  - An approval with a `payload.kind` is acted on the moment it is recorded:
 *    the email leaves, the file is rewritten, the held act runs on a computer.
 *    An approved merge is read by the merge gate at any time after.
 *  - A rejected email draft is thrown away at once.
 *
 * Every other decision is a record an Agent reads later. A LEAF module, like
 * `individual-decision.ts`.
 */
export function approvalDecisionIsFinal(
    row: Pick<AgentActionProposal, 'actionType' | 'payload' | 'status'>,
): boolean {
    const kind = row.payload?.kind;
    if (row.status === 'rejected') return kind === 'email-draft';
    const actsAtOnce = typeof kind === 'string' && kind.length > 0;
    return actsAtOnce || row.actionType === 'merge_pull_request';
}
