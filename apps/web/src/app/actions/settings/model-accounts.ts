'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ModelAccountView } from '@ever-works/contracts';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { ApiResponseError } from '@/lib/api/server-api';
import {
    modelAccountsAPI,
    type CreateModelAccountPayload,
    type ReorderModelAccountsPayload,
    type ReplaceModelAccountKeyPayload,
    type UpdateModelAccountPayload,
} from '@/lib/api/model-accounts';

/**
 * Model accounts (Settings → Models): server actions over the accounts API.
 *
 * A refusal comes back as a value with the API's own `code`, so the screen can
 * say it in the person's language. The API's message is kept beside it for the
 * refusals the screen has no sentence for.
 */

const SETTINGS_PAGE_PATTERN = '/[locale]/(dashboard)/settings/models';

export interface ModelAccountRefusal {
    message: string;
    code: string | null;
    /** For `limit_reached`: which of the two limits. */
    limitScope: string | null;
}

export type ModelAccountActionResult<T> =
    { success: true; data: T } | { success: false; refusal: ModelAccountRefusal };

export async function addModelAccountAction(
    payload: CreateModelAccountPayload,
): Promise<ModelAccountActionResult<ModelAccountView>> {
    return change(() => modelAccountsAPI.create(payload));
}

export async function updateModelAccountAction(
    id: string,
    payload: UpdateModelAccountPayload,
): Promise<ModelAccountActionResult<ModelAccountView>> {
    return change(() => modelAccountsAPI.update(id, payload));
}

export async function replaceModelAccountKeyAction(
    id: string,
    payload: ReplaceModelAccountKeyPayload,
): Promise<ModelAccountActionResult<ModelAccountView>> {
    return change(() => modelAccountsAPI.replaceCredentials(id, payload));
}

export async function checkModelAccountAction(
    id: string,
): Promise<ModelAccountActionResult<ModelAccountView>> {
    return change(() => modelAccountsAPI.check(id));
}

export async function reorderModelAccountsAction(
    payload: ReorderModelAccountsPayload,
): Promise<ModelAccountActionResult<ModelAccountView[]>> {
    return change(() => modelAccountsAPI.reorder(payload));
}

export async function removeModelAccountAction(
    id: string,
): Promise<ModelAccountActionResult<null>> {
    return change(async () => {
        await modelAccountsAPI.remove(id);
        return null;
    });
}

async function change<T>(run: () => Promise<T>): Promise<ModelAccountActionResult<T>> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    try {
        const data = await run();
        revalidatePath(SETTINGS_PAGE_PATTERN, 'page');
        return { success: true, data };
    } catch (error) {
        return { success: false, refusal: toRefusal(error) };
    }
}

function toRefusal(error: unknown): ModelAccountRefusal {
    if (error instanceof ApiResponseError) {
        return {
            message: error.message,
            code: error.code ?? null,
            limitScope: textOrNull(error.details?.scope),
        };
    }
    return { message: messageOf(error), code: null, limitScope: null };
}

function textOrNull(value: unknown): string | null {
    if (typeof value === 'string') return value;
    return null;
}

function messageOf(error: unknown): string {
    if (error instanceof Error) return error.message;
    return '';
}
