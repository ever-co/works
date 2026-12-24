import { KbDocumentStatus, KbReviewState } from '../entities/kb-types';
import type { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import { neutralizeUntrustedLine } from '../utils/untrusted-content';

export type KbWithheldReason = 'archived' | 'draft' | 'waits_for_review' | 'replaced';

const MAX_PATH_CHARS = 120;

const WITHHELD_WORDS: Record<KbWithheldReason, string> = {
    archived: 'is archived',
    draft: 'is a draft',
    waits_for_review: 'waits for review by a person',
    replaced: 'was replaced by a merged document',
};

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

export function describeWithheld(path: string, reason: KbWithheldReason): string {
    const shownPath = neutralizeUntrustedLine(path, { maxChars: MAX_PATH_CHARS });
    return `The document "${shownPath}" ${WITHHELD_WORDS[reason]}, so it was not read.`;
}

/** One sentence for an answer that leaves documents out, `null` when it leaves out none. */
export function describeLeftOut(count: number): string | null {
    if (count <= 0) return null;
    if (count === 1) {
        return '1 more document is left out here: it is a draft, is archived, waits for review by a person or was replaced by a merged one.';
    }
    return `${count} more documents are left out here: they are drafts, are archived, wait for review by a person or were replaced by a merged one.`;
}
