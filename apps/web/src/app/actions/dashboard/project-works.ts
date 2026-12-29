'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { workAPI } from '@/lib/api';
import { ApiResponseError } from '@/lib/api/server-api';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { NoAnswerError } from '@/lib/no-answer-error';
import {
    PROJECT_WORKS_DISABLED,
    projectSlugFromName,
    readProjectDraft,
    type CreateProjectResult,
} from '@/lib/works/project-work.shared';

/** The first free slug of the name: the API refuses one that is taken instead of moving on. */
async function freeProjectSlug(name: string): Promise<string | undefined> {
    const wanted = projectSlugFromName(name);
    const { available, slug, suggestion } = await workAPI.checkSlug(wanted);
    if (available) return slug;
    return suggestion;
}

/** The API gave no clear "no", so the Project may be there all the same. */
function isWithoutClearAnswer(error: unknown): error is Error {
    if (error instanceof NoAnswerError) return true;
    return error instanceof ApiResponseError && error.statusCode >= 500;
}

/** The text of a server fault is for the console: it can name a table or a query. */
async function lostAnswerText(error: Error): Promise<string> {
    if (error instanceof NoAnswerError) return error.message;
    const t = await getTranslations('api.errors');
    return t('serverFailedToChange');
}

/**
 * Create a Project: a Work with Tasks, Goals and a team, and no repository. It appears in the
 * workspace the person is in, like every other Work.
 */
export async function createProjectWork(input: {
    name: string;
    description?: string;
}): Promise<CreateProjectResult> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const draft = readProjectDraft(input);
    if (!draft) {
        return { success: false, isDisabled: false };
    }

    try {
        const slug = await freeProjectSlug(draft.name);
        const work = await workAPI.createProject({ ...draft, slug });
        revalidatePath('/works');
        return { success: true, project: { id: work.id, name: work.name } };
    } catch (error) {
        console.error('Failed to create project:', error);
        if (isWithoutClearAnswer(error)) {
            return { success: false, error: await lostAnswerText(error), isLostAnswer: true };
        }
        if (!(error instanceof ApiResponseError)) {
            return { success: false, isDisabled: false };
        }
        return {
            success: false,
            isDisabled: error.code === PROJECT_WORKS_DISABLED,
            error: error.message,
        };
    }
}
