import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { resumeSchedule } from '@/app/actions/dashboard/schedules';
import { ACCOUNT_REQUIRED_CODE } from '@/lib/anonymous/account-required';
import type { ScheduleEntry } from '@/lib/api/schedules';
import { answerOrNone, NO_ANSWER_CODE } from './schedule-answer';

/**
 * Resume one Schedule and say how it went, the same from the menu and from the row.
 * `onRefused` says why when the caller knows more than "it did not work".
 */
export function useResumeSchedule(
    scheduleId: string,
    onChanged?: (updated?: ScheduleEntry) => void,
    onRefused?: (code: string) => void,
): () => Promise<void> {
    const t = useTranslations('dashboard.schedules');
    const tRequired = useTranslations('anonymousAccount.required');

    return async () => {
        const response = await answerOrNone(resumeSchedule(scheduleId));
        if (!response.ok) {
            if (response.code === NO_ANSWER_CODE) {
                toast.error(t('noAnswer'));
                return;
            }
            if (response.code === ACCOUNT_REQUIRED_CODE) {
                toast.error(tRequired('schedule'));
                return;
            }
            if (onRefused) {
                onRefused(response.code);
                return;
            }
            toast.error(t('resumeFailed'));
            return;
        }
        toast.success(t('resumeToast'));
        onChanged?.(response.schedule);
    };
}
