import { KbDocumentStatus, KbReviewState } from '../entities/kb-types';
import type { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';

export type KbWithheldReason = 'archived' | 'draft' | 'waits_for_review' | 'replaced';

/**
 * Why a document is kept out of what a model reads, or `null` when it may be read: the rule
 * `KnowledgeBaseService.resolveContext` has for the documents it adds to a prompt. A person sees
 * all of them on the page.
 */
export function whyWithheldFromModels(
    document: Pick<WorkKnowledgeDocument, 'status' | 'reviewState' | 'consolidation'>,
): KbWithheldReason | null {
    if (document.status === KbDocumentStatus.ARCHIVED) return 'archived';
    if (document.status !== KbDocumentStatus.ACTIVE) return 'draft';
    if (document.reviewState === KbReviewState.PROPOSED) return 'waits_for_review';
    if (document.consolidation?.state === 'superseded') return 'replaced';
    return null;
}
