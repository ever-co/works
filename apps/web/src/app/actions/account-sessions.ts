'use server';

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { accountSessionsAPI } from '@/lib/api/account-sessions';
import { ApiResponseError } from '@/lib/api/server-api';
import { ROUTES } from '@/lib/constants';

export type SignOutResult = { success: true } | { success: false; error: string };

const LONGEST_SESSION_ID = 255;

function isSessionId(id: unknown): id is string {
    if (typeof id !== 'string') return false;
    return id.length > 0 && id.length <= LONGEST_SESSION_ID;
}

/** The session ended on its own or from another window, which is what the person asked for. */
function isGoneAlready(error: unknown): boolean {
    return error instanceof ApiResponseError && error.statusCode === 404;
}

async function failed(): Promise<SignOutResult> {
    const t = await getTranslations('dashboard.settings.security.signedInPlaces');
    return { success: false, error: t('failed') };
}

export async function signOutOnePlace(id: string): Promise<SignOutResult> {
    if (!isSessionId(id)) return failed();

    try {
        await accountSessionsAPI.end(id);
    } catch (error) {
        if (!isGoneAlready(error)) {
            console.error('A session could not be signed out:', error);
            return failed();
        }
    }

    revalidatePath(ROUTES.DASHBOARD_SETTINGS_SECURITY);
    return { success: true };
}

export async function signOutOtherPlaces(): Promise<SignOutResult> {
    try {
        await accountSessionsAPI.endOthers();
    } catch (error) {
        console.error('The other sessions could not be signed out:', error);
        return failed();
    }

    revalidatePath(ROUTES.DASHBOARD_SETTINGS_SECURITY);
    return { success: true };
}
