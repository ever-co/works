import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import type { KbDocumentBodyDto, UpdateKbDocumentInput } from '@ever-works/contracts';
import { updateKbDocumentAction } from '@/app/actions/works/kb-document';
import type { KbActionResult } from '@/app/actions/works/kb-document-error';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

/** Saves fields of a document. A lost connection answers like a refusal, never with a thrown error. */
export function useSaveDocument(workId: string, docId: string) {
    const answerOf = useAnswerOf();
    return useCallback(
        async (body: UpdateKbDocumentInput): Promise<KbActionResult<KbDocumentBodyDto>> =>
            answerOf(updateKbDocumentAction({ workId, docId, body }), { canRepeat: true }),
        [answerOf, workId, docId],
    );
}

/** Why a field was not saved, in the page language when the reason is a known one. */
export function useNotSavedText() {
    const t = useTranslations('dashboard.workDetail.kb.workbench');
    return useCallback(
        (result: KbActionResult<unknown>, fallback: string): string => {
            switch (result.problem) {
                case 'locked':
                    return t('locked');
                case 'forbidden':
                    return t('notSaved.forbidden');
                case 'signedOut':
                    return t('notSaved.signedOut');
                default:
                    return result.error ?? fallback;
            }
        },
        [t],
    );
}
