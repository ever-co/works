'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type {
    PublishedBoardDto,
    SharedViewSettingsDto,
    UpdateSharedViewDto,
} from '@ever-works/contracts/api';
import { accountRequiredMessageOf } from '@/lib/anonymous/account-required';
import { ApiResponseError } from '@/lib/api/server-api';
import { sharedViewAPI } from '@/lib/api/shared-view';
import { ROUTES } from '@/lib/constants';
import { demoErrorMessageOf } from '@/lib/demo/demo-errors';

export interface SharedViewFailure {
    success: false;
    /** What to tell the person, in the page language. */
    error: string;
    /** The settings as they are now, when the page was out of date. */
    current?: SharedViewSettingsDto;
}

export type SharedViewResult<T> = { success: true; data: T } | SharedViewFailure;

type FailureTextKey = 'load' | 'save' | 'preview' | 'outOfDate';

async function failureOf(error: unknown, key: FailureTextKey): Promise<SharedViewFailure> {
    unstable_rethrow(error);
    console.error('[shared-view] request failed:', error);
    const ownText = demoErrorMessageOf(error) ?? accountRequiredMessageOf(error);
    if (ownText) return { success: false, error: ownText };
    const t = await getTranslations('dashboard.sharing.errors');
    return { success: false, error: t(key) };
}

export async function getSharedView(
    organizationId: string,
): Promise<SharedViewResult<SharedViewSettingsDto>> {
    try {
        return { success: true, data: await sharedViewAPI.get(organizationId) };
    } catch (error) {
        return failureOf(error, 'load');
    }
}

export async function previewSharedView(
    organizationId: string,
): Promise<SharedViewResult<PublishedBoardDto>> {
    try {
        return { success: true, data: await sharedViewAPI.preview(organizationId) };
    } catch (error) {
        return failureOf(error, 'preview');
    }
}

/** The Back button must not bring back the page as it was before the change. */
function forgetOlderPage() {
    revalidatePath(ROUTES.DASHBOARD_SETTINGS_SHARING);
}

export async function createSharedView(
    organizationId: string,
): Promise<SharedViewResult<SharedViewSettingsDto>> {
    try {
        const settings = await sharedViewAPI.enable(organizationId);
        forgetOlderPage();
        return { success: true, data: settings };
    } catch (error) {
        return failureOf(error, 'save');
    }
}

export async function updateSharedView(
    organizationId: string,
    changes: UpdateSharedViewDto,
): Promise<SharedViewResult<SharedViewSettingsDto>> {
    try {
        const settings = await sharedViewAPI.update(organizationId, changes);
        forgetOlderPage();
        return { success: true, data: settings };
    } catch (error) {
        return failureOf(error, 'save');
    }
}

function isOutOfDate(error: unknown): boolean {
    return error instanceof ApiResponseError && error.statusCode === 409;
}

/**
 * Replaces the link. When another tab was faster, nothing is replaced a second time: the answer
 * carries the link that tab made.
 */
export async function regenerateSharedViewLink(
    organizationId: string,
    expectedRotationCount: number,
): Promise<SharedViewResult<SharedViewSettingsDto>> {
    try {
        const settings = await sharedViewAPI.regenerate(organizationId, expectedRotationCount);
        forgetOlderPage();
        return { success: true, data: settings };
    } catch (error) {
        if (!isOutOfDate(error)) return failureOf(error, 'save');

        const latest = await getSharedView(organizationId);
        if (!latest.success) return latest;
        const failure = await failureOf(error, 'outOfDate');
        return { ...failure, current: latest.data };
    }
}
