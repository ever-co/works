'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type {
    AutonomyGrantWriteInput,
    RailRefusalDto,
    RailRefusalListDto,
    ResolvedLadder,
} from '@ever-works/contracts';
import { getAuthFromCookie } from '@/lib/auth';
import { loadErrorText } from '@/lib/api/load-error-text';
import { safetyAPI } from '@/lib/api/safety';
import type { RefusalFilters } from '@/lib/api/safety.shared';
import { ROUTES } from '@/lib/constants';

/**
 * Settings → Safety and Agent → Safety. The API decides who may change a rung and how far it
 * may move: these actions pass its answer on, also when it refuses.
 */

const SETTINGS_PAGE_PATTERN = '/[locale]/(dashboard)/settings/safety';
const AGENT_PAGE_PATTERN = '/[locale]/(dashboard)/agents/[id]/safety';

export type SafetyActionResult<T> =
    { success: true; data: T; error: null } | { success: false; data: null; error: string };

async function ensureAuth(): Promise<void> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

async function answer<T>(ask: () => Promise<T>): Promise<SafetyActionResult<T>> {
    try {
        return { success: true, data: await ask(), error: null };
    } catch (error) {
        return { success: false, data: null, error: await loadErrorText(error) };
    }
}

function revalidateLadders(): void {
    revalidatePath(SETTINGS_PAGE_PATTERN, 'page');
    revalidatePath(AGENT_PAGE_PATTERN, 'page');
}

export async function setSafetyRungAction(
    input: AutonomyGrantWriteInput,
): Promise<SafetyActionResult<ResolvedLadder>> {
    await ensureAuth();
    const result = await answer(() => safetyAPI.setRung(input));
    if (result.success) revalidateLadders();
    return result;
}

export async function revertSafetyRungAction(
    grantId: string,
    agentId?: string,
): Promise<SafetyActionResult<ResolvedLadder>> {
    await ensureAuth();
    const result = await answer(() => safetyAPI.revertRung(grantId, agentId));
    if (result.success) revalidateLadders();
    return result;
}

export async function listSafetyRefusalsAction(
    filters: RefusalFilters,
    cursor?: string,
): Promise<SafetyActionResult<RailRefusalListDto>> {
    await ensureAuth();
    return answer(() => safetyAPI.refusals(filters, cursor));
}

export async function expandSafetyRefusalsAction(
    collapseKey: string,
): Promise<SafetyActionResult<RailRefusalDto[]>> {
    await ensureAuth();
    return answer(() => safetyAPI.refusalGroup(collapseKey));
}
