import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { resumeSchedule } from '@/app/actions/dashboard/schedules';
import { ACCOUNT_REQUIRED_CODE } from '@/lib/anonymous/account-required';
import type { ScheduleEntry } from '@/lib/api/schedules';

/** Resume one Schedule and say how it went, the same from the menu and from the row. */
export function useResumeSchedule(
    scheduleId: string,
    onChanged?: (updated?: ScheduleEntry) => void,
): () => Promise<void> {
    const t = useTranslations('dashboard.schedules');
    const tRequired = useTranslations('anonymousAccount.required');

    return async () => {
        const response = await resumeSchedule(scheduleId);
        if (!response.ok) {
            const needsAccount = response.code === ACCOUNT_REQUIRED_CODE;
            toast.error(needsAccount ? tRequired('schedule') : t('resumeFailed'));
            return;
        }
        toast.success(t('resumeToast'));
        onChanged?.(response.schedule);
    };
}
