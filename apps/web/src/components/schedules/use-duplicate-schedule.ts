import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { duplicateSchedule } from '@/app/actions/dashboard/schedules';
import { answerOrNone, NO_ANSWER_CODE } from './schedule-answer';

/** Copy one Schedule and say where the copy is. The copy starts paused. */
export function useDuplicateSchedule(
    scheduleId: string,
    onCopied?: () => void,
): () => Promise<void> {
    const t = useTranslations('dashboard.schedules.duplicateCopy');
    const tSchedules = useTranslations('dashboard.schedules');
    const router = useRouter();

    return async () => {
        const response = await answerOrNone(duplicateSchedule(scheduleId));
        if (!response.ok) {
            if (response.code === NO_ANSWER_CODE) {
                toast.error(tSchedules('noAnswer'));
                return;
            }
            toast.error(t('failed'));
            return;
        }
        const { name, ownerLink } = response.copy;
        toast.success(t('done', { name }), {
            action: { label: t('open'), onClick: () => router.push(ownerLink) },
        });
        onCopied?.();
    };
}
