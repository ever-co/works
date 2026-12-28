'use server';

import { redirect } from 'next/navigation';
import type { ConnectionScopePresetId } from '@ever-works/contracts';
import { loadAccessLevels } from '@/lib/access-levels-data';
import { ApiResponseError } from '@/lib/api/server-api';
import { toolGrantsAPI } from '@/lib/api/tool-grants';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import {
    applyToolAccessChange,
    saysNothing,
    type ToolAccessChange,
    type ToolAccessResult,
    type ToolAccessTarget,
    type ToolAccessView,
} from '@/lib/tool-access';

/**
 * Tool access card of a Work and an Organization. Every read and write goes
 * through the tool-grants routes, which check who may see and change the level.
 *
 * Each change is applied to the row as it is stored NOW, never to the row the
 * browser last saw: a PUT replaces the whole row, so an old copy would open
 * again what somebody blocked in another tab a minute ago.
 */

async function ensureAuth(): Promise<void> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

async function readView(target: ToolAccessTarget): Promise<ToolAccessView> {
    const [access, levels] = await Promise.all([
        toolGrantsAPI.listScopeTools(target),
        loadAccessLevels(target),
    ]);
    return { access, levels };
}

async function saved(target: ToolAccessTarget): Promise<ToolAccessResult> {
    const view = await readView(target).catch(() => null);
    return { success: true, view };
}

function refused(error: unknown): ToolAccessResult {
    const code = error instanceof ApiResponseError ? error.code : undefined;
    if (code === 'preset_requires_reapproval') return { success: false, reason: 'reapproval' };
    return { success: false, reason: 'failed' };
}

export async function getToolAccessAction(target: ToolAccessTarget): Promise<ToolAccessResult> {
    await ensureAuth();
    try {
        return { success: true, view: await readView(target) };
    } catch (error) {
        return refused(error);
    }
}

export async function changeToolAccessAction(
    target: ToolAccessTarget,
    change: ToolAccessChange,
): Promise<ToolAccessResult> {
    await ensureAuth();
    try {
        const { grantRow } = await toolGrantsAPI.listScopeTools(target);
        const lists = applyToolAccessChange(grantRow, change);
        if (!saysNothing(lists)) {
            await toolGrantsAPI.upsert({ ...target, ...lists });
        } else if (grantRow) {
            await toolGrantsAPI.remove(grantRow.id);
        }
    } catch (error) {
        return refused(error);
    }
    return saved(target);
}

/** Removes every rule of this level. The row id is read here, so no other level's row can go. */
export async function clearToolAccessAction(target: ToolAccessTarget): Promise<ToolAccessResult> {
    await ensureAuth();
    try {
        const { grantRow } = await toolGrantsAPI.listScopeTools(target);
        if (grantRow) await toolGrantsAPI.remove(grantRow.id);
    } catch (error) {
        return refused(error);
    }
    return saved(target);
}

export async function setToolAccessLevelAction(
    target: ToolAccessTarget,
    providerId: string,
    preset: ConnectionScopePresetId,
): Promise<ToolAccessResult> {
    await ensureAuth();
    try {
        await toolGrantsAPI.applyPreset({ ...target, providerId, preset });
    } catch (error) {
        return refused(error);
    }
    return saved(target);
}
