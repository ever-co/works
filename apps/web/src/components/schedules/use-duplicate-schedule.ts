import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { duplicateSchedule } from '@/app/actions/dashboard/schedules';

/** Copy one Schedule and say where the copy is. The copy starts paused. */
export function useDuplicateSchedule(
    scheduleId: string,
    onCopied?: () => void,
): () => Promise<void> {
    const t = useTranslations('dashboard.schedules.duplicateCopy');
    const router = useRouter();

    return async () => {
        const response = await duplicateSchedule(scheduleId);
        if (!response.ok) {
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
