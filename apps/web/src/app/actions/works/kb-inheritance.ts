'use server';

import { revalidatePath } from 'next/cache';
import type {
    KbInheritableClass,
    KbInheritanceMode,
    KbInheritanceSettings,
} from '@ever-works/contracts';
import { kbAPI } from '@/lib/api/kb';
import { ApiResponseError } from '@/lib/api/server-api';
import { ROUTES } from '@/lib/constants';

/** Why the choice was not saved; the screen has a text for each. */
export type KbInheritanceProblem = 'errorForbidden' | 'errorFailed';

export type KbInheritanceResult =
    | { ok: true; modes: KbInheritanceSettings['modes'] }
    | { ok: false; problem: KbInheritanceProblem };

/** Chooses what a Work does with the company documents of one class. */
export async function updateKbInheritanceAction(args: {
    workId: string;
    documentClass: KbInheritableClass;
    mode: KbInheritanceMode;
}): Promise<KbInheritanceResult> {
    const { workId, documentClass, mode } = args;
    try {
        const settings = await kbAPI.updateInheritance(workId, { [documentClass]: mode });
        revalidatePath(ROUTES.DASHBOARD_WORK_KB(workId));
        return { ok: true, modes: settings.modes };
    } catch (error) {
        console.error('[kb-company-documents] failed to save the choice:', error);
        const isForbidden = error instanceof ApiResponseError && error.statusCode === 403;
        return { ok: false, problem: isForbidden ? 'errorForbidden' : 'errorFailed' };
    }
}
