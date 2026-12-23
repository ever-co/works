'use server';

import { getTranslations } from 'next-intl/server';
import {
    worksAPI,
    type QuickCreateWorkRequest,
    type QuickCreateWorkResponse,
} from '@/lib/api/works';
import { ApiResponseError } from '@/lib/api/server-api';
import type { ActionResult } from '@/app/actions/plugins';

/** The provider categories of a refusal the wizard has a name for. */
const NAMED_PROVIDERS = ['pipeline', 'ai', 'search', 'contentExtractor', 'screenshot'] as const;

/**
 * The message the wizard shows for a failed quick-create. A provider refusal (the API's
 * `{ message, providerErrors }` envelope, the same one the Generate form gets) names each
 * missing provider on its own line, so a visitor sees what to set up rather than only
 * "One or more selected providers are not available."
 */
async function quickCreateErrorMessage(error: unknown): Promise<string> {
    const t = await getTranslations('onboarding.setup.console');
    if (!(error instanceof Error)) {
        return t('errors.start');
    }
    const providerErrors =
        error instanceof ApiResponseError ? error.details?.providerErrors : undefined;
    if (!providerErrors || typeof providerErrors !== 'object' || Array.isArray(providerErrors)) {
        return error.message || t('errors.start');
    }
    const providerName = (category: string) => {
        const named = NAMED_PROVIDERS.find((name) => name === category);
        if (named === undefined) {
            return category;
        }
        return t(`providers.${named}`);
    };
    const lines = Object.entries(providerErrors as Record<string, unknown>)
        .filter(([, message]) => typeof message === 'string' && message.length > 0)
        .map(([category, message]) =>
            t('providers.line', { provider: providerName(category), message: message as string }),
        );
    return [error.message, ...lines].filter(Boolean).join('\n');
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
            code: error instanceof ApiResponseError ? error.code : undefined,
        };
    }
}
