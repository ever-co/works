import type { LostAnswer } from '@/lib/lost-answer';
import { GENERATED_WORK_SLUG_MAX_LENGTH, slugFromName } from './work-slug.shared';

/** The limits of `POST /api/works/projects` (`CreateProjectWorkDto`). */
export const PROJECT_NAME_MAX_LENGTH = 100;
export const PROJECT_DESCRIPTION_MAX_LENGTH = 2000;

/** The API's code while `EVER_WORKS_PROJECT_WORKS_ENABLED` is not on. */
export const PROJECT_WORKS_DISABLED = 'project_works_disabled';

export type CreateProjectResult =
    | { success: true; project: { id: string; name: string } }
    | { success: false; isDisabled: boolean; error?: string }
    | LostAnswer;

/** A clear "no": there is no new Project. After a `LostAnswer` there may be one. */
export type CreateProjectRefusal = Exclude<CreateProjectResult, { success: true } | LostAnswer>;

/**
 * The slug a Project's name asks for. Sent with every create because the API keeps only a-z and
 * 0-9 of a name: it refuses "オフィス移転" and turns "Équipe" into `quipe`.
 */
export function projectSlugFromName(name: string): string {
    return slugFromName(name, 'project', GENERATED_WORK_SLUG_MAX_LENGTH);
}

/** What the form sends; `null` when the name is blank or a field is longer than the API takes. */
export function readProjectDraft(input: {
    name: string;
    description?: string;
}): { name: string; description?: string } | null {
    const name = input.name.trim();
    const description = (input.description ?? '').trim();
    const isNameAllowed = name.length > 0 && name.length <= PROJECT_NAME_MAX_LENGTH;
    const isDescriptionAllowed = description.length <= PROJECT_DESCRIPTION_MAX_LENGTH;
    if (!isNameAllowed || !isDescriptionAllowed) return null;
    if (!description) return { name };
    return { name, description };
}
