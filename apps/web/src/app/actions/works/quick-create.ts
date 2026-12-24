'use server';

import { getTranslations } from 'next-intl/server';
import {
    worksAPI,
    type QuickCreateWorkRequest,
    type QuickCreateWorkResponse,
} from '@/lib/api/works';
import { ApiResponseError } from '@/lib/api/server-api';
import type { ActionResult } from '@/app/actions/plugins';
import { providerRefusalText } from '@/lib/works/provider-refusal.server';
import { startRefusalCode } from '@/lib/works/start-refusal';

/**
 * The message the wizard shows for a failed quick-create. A provider refusal names each missing
 * provider on its own line.
 */
async function quickCreateErrorMessage(error: unknown): Promise<string> {
    const t = await getTranslations('onboarding.setup.console');
    if (!(error instanceof Error)) {
        return t('errors.start');
    }
    const refusal = await providerRefusalText(error);
    if (refusal !== undefined) {
        return refusal;
    }
    return error.message || t('errors.start');
}

/**
 * EW-617 G4 — server action that the wizard's `CreateWorkStep` calls when
 * the user clicks "Generate now". Mirrors the existing onboarding action
 * shape (success-or-error envelope) so callers can `if (!result.success)`
 * uniformly.
 */
export async function quickCreateWorkAction(
    body: QuickCreateWorkRequest,
): Promise<ActionResult<QuickCreateWorkResponse> & { code?: string }> {
    try {
        const data = await worksAPI.quickCreate(body);
        return { success: true, data };
    } catch (error) {
        console.error('Failed to quick-create work:', error);
        return {
            success: false,
            error: await quickCreateErrorMessage(error),
            code: error instanceof ApiResponseError ? startRefusalCode(error) : undefined,
        };
    }
}
