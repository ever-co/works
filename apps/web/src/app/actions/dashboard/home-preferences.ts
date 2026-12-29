'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { keepHideableHomeBlocks, type HomeHideableBlockId } from '@ever-works/contracts';
import { homeAPI } from '@/lib/api/home';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

export interface HiddenHomeBlocksChange {
    hide?: readonly HomeHideableBlockId[];
    show?: readonly HomeHideableBlockId[];
}

/**
 * Hide or show blocks of Home (AW-19). The change is made to what is stored
 * now: a page that was open for a while must not undo what the same person
 * chose on another device. Answers whether it was saved instead of throwing,
 * so the page can return to what is stored and say so.
 */
export async function updateHomePreferencesAction({
    hide = [],
    show = [],
}: HiddenHomeBlocksChange): Promise<boolean> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
    try {
        const stored = await homeAPI.preferences();
        const wanted = [...keepHideableHomeBlocks(stored.hiddenBlocks), ...hide];
        const hiddenBlocks = wanted.filter((blockId) => !show.includes(blockId));
        await homeAPI.updatePreferences(keepHideableHomeBlocks(hiddenBlocks));
    } catch (error) {
        console.error('[home] /api/home/preferences was not updated', error);
        return false;
    }
    revalidatePath('/[locale]/(dashboard)/(home)', 'page');
    return true;
}
