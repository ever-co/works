'use server';

import { revalidatePath } from 'next/cache';
import { workAPI } from '@/lib/api';
import { ApiResponseError } from '@/lib/api/server-api';
import { getAuthFromCookie } from '@/lib/auth';
import { signedOutMessage } from '@/lib/auth/signed-out-message';
import { ROUTES } from '@/lib/constants';
import {
    repositoryNameCheckResult,
    repositoryRefusalKey,
    type RepositoryNameCheckResult,
} from '@/lib/works/repository-name-check.shared';

const FORBIDDEN = 403;
const TOO_MANY_REQUESTS = 429;

function failedCheck(error: unknown): RepositoryNameCheckResult {
    if (!(error instanceof ApiResponseError)) {
        return { outcome: 'failed' };
    }
    const refusal = repositoryRefusalKey(error.details?.reason);
    if (refusal) {
        const previous = error.details?.previous;
        return {
            outcome: 'refused',
            refusal,
            previous: typeof previous === 'string' ? previous : '',
        };
    }
    if (error.statusCode === FORBIDDEN) {
        return { outcome: 'notAllowed' };
    }
    if (error.statusCode === TOO_MANY_REQUESTS) {
        return { outcome: 'failed', message: error.message };
    }
    return { outcome: 'failed' };
}

/**
 * Asks GitHub whether the Work's linked repository was renamed or moved, and lets the Work
 * follow it. The new name comes from GitHub only, so nothing but the Work is passed on.
 */
export async function checkRepositoryName(workId: string): Promise<RepositoryNameCheckResult> {
    const user = await getAuthFromCookie();
    if (!user) {
        return { outcome: 'failed', message: await signedOutMessage() };
    }
    try {
        const answer = await workAPI.refreshSourceRepository(workId);
        if (answer.changed) {
            revalidatePath(ROUTES.DASHBOARD_WORK(workId), 'layout');
        }
        return repositoryNameCheckResult(answer);
    } catch (error) {
        return failedCheck(error);
    }
}
