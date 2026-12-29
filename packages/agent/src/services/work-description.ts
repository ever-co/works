import { BadRequestException } from '@nestjs/common';
import { maxLength } from 'class-validator';
import { workKindHasRepository } from '@ever-works/contracts';
import { sanitizeDescription, sanitizeText } from '../utils/sanitize.util';

/** One line that a Work shares with its repository. */
const WORK_DESCRIPTION_MAX_LENGTH = 500;

/** What `POST /api/works/projects` takes. */
const PROJECT_DESCRIPTION_MAX_LENGTH = 2000;

/**
 * The description an update stores. A Project has no repository, so it keeps its text with its line
 * breaks, and a longer one is refused as on create. Every other kind gets one line, cut at its limit.
 */
export function storableWorkDescription(
    kind: string | null | undefined,
    description: string | undefined,
): string | undefined {
    if (typeof description !== 'string') {
        return description;
    }
    if (workKindHasRepository(kind)) {
        return sanitizeDescription(description, WORK_DESCRIPTION_MAX_LENGTH);
    }
    const text = sanitizeText(description, { removeNewlines: false, collapseSpaces: false });
    if (!maxLength(text, PROJECT_DESCRIPTION_MAX_LENGTH)) {
        throw new BadRequestException({
            status: 'error',
            message: `description must be shorter than or equal to ${PROJECT_DESCRIPTION_MAX_LENGTH} characters`,
        });
    }
    return text;
}
