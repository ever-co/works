import type { WorkProposal } from '@/lib/api/work-proposals';

/** A person typed this Idea, so it carries no reasoning of an Agent to quote. */
export function isAddedByHand(idea: Pick<WorkProposal, 'source' | 'reasoning'>): boolean {
    return idea.source === 'user-manual' && !idea.reasoning;
}
