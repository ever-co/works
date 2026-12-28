'use client';

import { useTranslations } from 'next-intl';
import type { FieldProblem } from '@/lib/tasks/workflow-template-draft.shared';

/** The sentence under a field: a missing text is named by the field, a too long one is counted. */
export function useFieldProblemText() {
    const t = useTranslations('dashboard.workflowEditor');
    return (problem: FieldProblem | null, whenMissing: string): string | undefined => {
        if (!problem) return undefined;
        if (problem.kind === 'missing') return whenMissing;
        return t('errors.tooLong', { count: problem.count, max: problem.max });
    };
}
