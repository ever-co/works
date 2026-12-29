'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ModelPolicyView } from '@ever-works/contracts';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import { ApiResponseError } from '@/lib/api/server-api';
import { modelPoliciesAPI, type UpdateModelPolicyPayload } from '@/lib/api/model-policies';

/**
 * The workspace's default model (Settings → Models): server actions over the
 * model policies API. A refusal comes back as a value, so the screen can say it
 * in the person's language.
 */

const SETTINGS_PAGE_PATTERN = '/[locale]/(dashboard)/settings/models';
const FORBIDDEN = 403;

export type ModelPolicyRefusal = 'notAllowed' | 'providerGone' | 'generic';

export type ModelPolicyActionResult =
    { success: true; policy: ModelPolicyView } | { success: false; refusal: ModelPolicyRefusal };

/** Sets the default model, or with `null` leaves the choice to each provider's own settings. */
export async function saveWorkspaceDefaultModelAction(
    primaryModel: UpdateModelPolicyPayload['primaryModel'],
): Promise<ModelPolicyActionResult> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    try {
        const policy = await modelPoliciesAPI.updateWorkspace({ primaryModel });
        revalidatePath(SETTINGS_PAGE_PATTERN, 'page');
        return { success: true, policy };
    } catch (error) {
        return { success: false, refusal: toRefusal(error) };
    }
}

function toRefusal(error: unknown): ModelPolicyRefusal {
    if (!(error instanceof ApiResponseError)) return 'generic';
    if (error.statusCode === FORBIDDEN) return 'notAllowed';
    if (error.code === 'unknown_provider') return 'providerGone';
    return 'generic';
}
