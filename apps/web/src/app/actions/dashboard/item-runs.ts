'use server';

import { redirect } from 'next/navigation';
import { itemsGeneratorAPI } from '@/lib/api';
import { activityLogAPI, type ActivityLogEntry } from '@/lib/api/activity-log';
import { ApiResponseError } from '@/lib/api/server-api';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** Why a run over the items of a Work did not start. */
export type ItemRunRefusal =
    { reason: 'busy' } | { reason: 'no-screenshot-plugin' } | { reason: 'other'; message: string };

export type ItemRunStart =
    { started: true; activityId?: string } | { started: false; refusal: ItemRunRefusal };

/** How a run that takes pictures goes, as its Activity entry says. */
export type ItemPicturesState =
    | { name: 'running' }
    | {
          name: 'ended';
          saved: number;
          failed: number;
          stoppedEarly: boolean;
          /** What most pages failed with, in the server's words. */
          mainError?: string;
      }
    | { name: 'broken' };

const NO_SCREENSHOT_PLUGIN = 'NO_SCREENSHOT_PLUGIN';

async function requirePerson(): Promise<void> {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

function refusalOf(error: unknown): ItemRunRefusal {
    if (error instanceof ApiResponseError) {
        if (error.statusCode === 409) {
            return { reason: 'busy' };
        }
        if (error.code === NO_SCREENSHOT_PLUGIN) {
            return { reason: 'no-screenshot-plugin' };
        }
    }
    if (error instanceof Error) {
        return { reason: 'other', message: error.message };
    }
    return { reason: 'other', message: '' };
}

export async function startItemPictures(workId: string): Promise<ItemRunStart> {
    await requirePerson();
    try {
        const { activityId } = await itemsGeneratorAPI.startItemPictures(workId);
        return { started: true, activityId };
    } catch (error) {
        console.error('Item pictures did not start:', error);
        return { started: false, refusal: refusalOf(error) };
    }
}

export async function startItemLinks(
    workId: string,
    mode: 'missing' | 'all',
): Promise<ItemRunStart> {
    await requirePerson();
    try {
        await itemsGeneratorAPI.startItemLinks(workId, { mode });
        return { started: true };
    } catch (error) {
        console.error('Finding item links did not start:', error);
        return { started: false, refusal: refusalOf(error) };
    }
}

/** How the run goes, or `null` when its entry could not be read just now. */
export async function readItemPictures(activityId: string): Promise<ItemPicturesState | null> {
    await requirePerson();
    try {
        const { activity } = await activityLogAPI.getById(encodeURIComponent(activityId));
        return picturesStateOf(activity);
    } catch (error) {
        console.error('The entry of the item pictures could not be read:', error);
        return null;
    }
}

function picturesStateOf(activity: ActivityLogEntry): ItemPicturesState {
    if (activity.status === 'in_progress') {
        return { name: 'running' };
    }
    const { savedCount, errorCount, stoppedEarly, mainError } = activity.details ?? {};
    // A run that broke off has no counts.
    if (typeof savedCount !== 'number') {
        return { name: 'broken' };
    }
    const ended = {
        name: 'ended' as const,
        saved: savedCount,
        failed: Number(errorCount ?? 0),
        stoppedEarly: stoppedEarly === true,
    };
    if (typeof mainError !== 'string') {
        return ended;
    }
    return { ...ended, mainError };
}
