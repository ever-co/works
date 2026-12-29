import { workKindHasRepository } from '@ever-works/contracts';
import type { MarkdownFieldVariant } from '@/lib/markdown/markdown-equivalence';
import { PROJECT_DESCRIPTION_MAX_LENGTH } from '@/lib/works/project-work.shared';

/**
 * A Work's description, as the API takes it (`CreateWorkDto` /
 * `UpdateWorkDto`): required, at most 500 characters, and kept on ONE line
 * (`sanitizeDescription` removes line breaks). The forms edit it with
 * `MarkdownField variant="inline"`: inline formatting only, which the Work
 * page renders and which survives that sanitizing.
 */
export const WORK_DESCRIPTION_MAX_LENGTH = 500;

interface DescriptionField {
    variant: MarkdownFieldVariant;
    maxLength: number;
}

/** A Project has no repository to share one line with: it keeps a longer text with its line breaks. */
export function descriptionFieldOf(kind?: string | null): DescriptionField {
    if (workKindHasRepository(kind)) {
        return { variant: 'inline', maxLength: WORK_DESCRIPTION_MAX_LENGTH };
    }
    return { variant: 'document', maxLength: PROJECT_DESCRIPTION_MAX_LENGTH };
}
