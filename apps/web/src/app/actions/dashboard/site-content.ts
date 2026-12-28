'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import {
    WORK_SITE_CONTENT_ERROR_CODES as CODES,
    type SaveWorkSiteContentRequest,
    type SaveWorkSiteContentResponse,
    type WorkSiteContentResponse,
} from '@ever-works/contracts/api';
import { loadErrorText } from '@/lib/api/load-error-text';
import { ApiResponseError } from '@/lib/api/server-api';
import { siteContentAPI } from '@/lib/api/site-content';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

export type SiteContentLoad =
    { status: 'loaded'; copy: WorkSiteContentResponse } | { status: 'failed'; message: string };

export type SiteContentSave =
    | { status: 'saved'; saved: SaveWorkSiteContentResponse }
    | { status: 'changedMeanwhile' }
    | { status: 'failed'; message: string };

async function requireUser(): Promise<void> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

function codeOf(error: unknown): string | undefined {
    if (error instanceof ApiResponseError) {
        return error.code;
    }
    return undefined;
}

/** What went wrong and what to do about it, in the person's language where the API names the case. */
async function failureText(error: unknown): Promise<string> {
    const t = await getTranslations('dashboard.workDetail.homePage.errors');
    switch (codeOf(error)) {
        case CODES.UNREADABLE:
            return t('unreadable');
        case CODES.NOT_GENERATED:
            return t('notGenerated');
        case CODES.INVALID:
            return t('invalid');
        case CODES.PULL_REQUEST_WITHHELD: {
            const { details } = error as ApiResponseError;
            return t('withheld', { branch: String(details?.branch ?? '') });
        }
        default:
            return loadErrorText(error);
    }
}

export async function loadSiteContent(workId: string): Promise<SiteContentLoad> {
    await requireUser();
    try {
        const copy = await siteContentAPI.get(workId);
        return { status: 'loaded', copy };
    } catch (error) {
        return { status: 'failed', message: await failureText(error) };
    }
}

export async function saveSiteContent(
    workId: string,
    request: SaveWorkSiteContentRequest,
): Promise<SiteContentSave> {
    await requireUser();
    try {
        const saved = await siteContentAPI.save(workId, request);
        const isPublished = saved.changed && !saved.pullRequest;
        if (isPublished) {
            // The Back button shows a visited page as it was: with the old copy and its old version.
            revalidatePath(ROUTES.DASHBOARD_WORK_HOME_PAGE(workId));
        }
        return { status: 'saved', saved };
    } catch (error) {
        if (codeOf(error) === CODES.CHANGED_MEANWHILE) {
            return { status: 'changedMeanwhile' };
        }
        return { status: 'failed', message: await failureText(error) };
    }
}
