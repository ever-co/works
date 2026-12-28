'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { pauseSchedule, resumeSchedule } from '@/app/actions/dashboard/schedules';
import { answerOrNone, NO_ANSWER_CODE } from '@/components/schedules/schedule-answer';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { ACCOUNT_REQUIRED_CODE } from '@/lib/anonymous/account-required';

interface Refusal {
    code: string;
    reasonKey?: string | null;
}

/**
 * Pause and resume a repeating Task from its own page, with the same calls as the Schedules page.
 * `done` and `refused` say how the last one went.
 */
export function useRecurrencePause(taskId: string) {
    const t = useTranslations('dashboard.tasksPage.recurring');
    const tSchedules = useTranslations('dashboard.schedules');
    const tRequired = useTranslations('anonymousAccount.required');
    const dateTimeText = useDateTimeText();
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [done, setDone] = useState<string | null>(null);
    const [refused, setRefused] = useState<string | null>(null);
    const scheduleId = `recurring_task:${taskId}`;

    const refusalText = ({ code, reasonKey }: Refusal, fallback: string): string => {
        if (code === NO_ANSWER_CODE) return tSchedules('noAnswer');
        if (code === ACCOUNT_REQUIRED_CODE) return tRequired('schedule');
        if (reasonKey === 'ended') return tSchedules('controlReasons.ended');
        return fallback;
    };

    const start = (change: () => Promise<void>) => {
        setDone(null);
        setRefused(null);
        startTransition(change);
    };

    const pause = () =>
        start(async () => {
            const answer = await answerOrNone(pauseSchedule(scheduleId));
            if (!answer.ok) {
                setRefused(refusalText(answer, tSchedules('pauseFailed')));
                return;
            }
            router.refresh();
        });

    const resume = () =>
        start(async () => {
            const answer = await answerOrNone(resumeSchedule(scheduleId));
            if (!answer.ok) {
                setRefused(refusalText(answer, tSchedules('resumeFailed')));
                return;
            }
            const { nextRunAt } = answer.schedule;
            if (nextRunAt) {
                setDone(t('runningAgain', { date: dateTimeText(nextRunAt) }));
            } else {
                setDone(tSchedules('resumeToast'));
            }
            router.refresh();
        });

    return { pending, done, refused, pause, resume };
}
