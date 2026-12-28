'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { keepHideableHomeBlocks, type HomeHideableBlockId } from '@ever-works/contracts';
import { homeAPI } from '@/lib/api/home';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/**
 * Hide or show blocks of Home (AW-19). Answers whether it was saved instead of
 * throwing, so the page can return to what is stored and say so.
 */
export async function updateHomePreferencesAction(
    hiddenBlocks: readonly HomeHideableBlockId[],
): Promise<boolean> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
    try {
        await homeAPI.updatePreferences(keepHideableHomeBlocks(hiddenBlocks));
    } catch (error) {
        console.error('[home] PUT /api/home/preferences failed', error);
        return false;
    }
    revalidatePath('/[locale]/(dashboard)/(home)', 'page');
    return true;
}
