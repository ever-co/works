'use server';

import { z } from 'zod';
import { ZOD3_ERROR_MESSAGES } from '@ever-works/plugin/helpers';
import { workAPI } from '@/lib/api';
import { WorkScheduleBillingMode, WorkScheduleCadence } from '@/lib/api/enums';
import { getAuthFromCookie } from '@/lib/auth';
import { signedOutMessage } from '@/lib/auth/signed-out-message';
import { revalidatePath } from 'next/cache';
import { ROUTES } from '@/lib/constants';
import { getTranslations } from 'next-intl/server';
import type { ScheduledRunSkipReason } from '@/lib/api/types-only';
import { notStartedTextKey } from '@/lib/scheduled-run-skip';

const providerOverridesSchema = z
    .object({
        pipeline: z.string().optional(),
        ai: z.string().optional(),
        search: z.string().optional(),
        screenshot: z.string().optional(),
        contentExtractor: z.string().optional(),
    })
    .nullish();

const updateScheduleSchema = z.object({
    enable: z.boolean(),
    runImmediately: z.boolean().optional(),
    cadence: z.enum(WorkScheduleCadence),
    billingMode: z.enum(WorkScheduleBillingMode),
    maxFailureBeforePause: z.number().int().min(1).max(10),
    alwaysCreatePullRequest: z.boolean().optional(),
    providerOverrides: providerOverridesSchema,
});

/** An update that was asked for and did not start, with the text for the person. */
interface NotStarted {
    reason: ScheduledRunSkipReason;
    text: string;
}

async function describeNotStarted(reason: ScheduledRunSkipReason): Promise<NotStarted> {
    const t = await getTranslations('dashboard.workDetail.schedule.notStarted');
    return { reason, text: t(notStartedTextKey(reason)) };
}

export async function updateWorkSchedule(
    workId: string,
    payload: z.infer<typeof updateScheduleSchema>,
) {
    const user = await getAuthFromCookie();
    if (!user) {
        return { success: false, error: await signedOutMessage() };
    }

    const t = await getTranslations('dashboard.workDetail.schedule.actions');

    const validation = updateScheduleSchema.safeParse(payload, ZOD3_ERROR_MESSAGES);
    if (!validation.success) {
        return { success: false, error: validation.error.issues[0]?.message || t('invalid') };
    }

    try {
        const { run } = await workAPI.updateSchedule(workId, validation.data);
        revalidatePath(ROUTES.DASHBOARD_WORK(workId));
        revalidatePath(ROUTES.DASHBOARD_WORK_GENERATOR(workId));
        revalidatePath(ROUTES.DASHBOARD_WORK_SCHEDULE(workId));

        const notStarted = run ? await describeNotStarted(run.reason) : undefined;
        return {
            success: true,
            message: t('updated'),
            notStarted,
        };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : t('updateFailed'),
        };
    }
}

export async function runWorkSchedule(workId: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        return { success: false, error: await signedOutMessage() };
    }

    const t = await getTranslations('dashboard.workDetail.schedule.actions');

    try {
        const run = await workAPI.runSchedule(workId);
        revalidatePath(ROUTES.DASHBOARD_WORK(workId));
        revalidatePath(ROUTES.DASHBOARD_WORK_GENERATOR(workId));
        if (run.status === 'skipped' && run.reason) {
            const notStarted = await describeNotStarted(run.reason);
            return { success: false, error: notStarted.text, notStarted };
        }
        return { success: true, message: t('runStarted') };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : t('runFailed'),
        };
    }
}

export async function cancelWorkSchedule(workId: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        return { success: false, error: await signedOutMessage() };
    }

    const t = await getTranslations('dashboard.workDetail.schedule.actions');

    try {
        await workAPI.cancelSchedule(workId);
        revalidatePath(ROUTES.DASHBOARD_WORK(workId));
        return { success: true, message: t('cancelled') };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : t('cancelFailed'),
        };
    }
}
