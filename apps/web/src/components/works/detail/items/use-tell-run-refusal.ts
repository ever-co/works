'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ItemRunRefusal } from '@/app/actions/dashboard/item-runs';

/** Says over the page why a run did not start, to a person who has closed its window by then. */
export function useTellRunRefusal(): (refusal: ItemRunRefusal) => void {
    const t = useTranslations('dashboard.workDetail.items.runs');

    return (refusal) => {
        if (refusal.reason === 'busy') {
            toast.error(t('busy'));
            return;
        }
        if (refusal.reason === 'no-screenshot-plugin') {
            toast.error(t('noScreenshotPlugin'));
            return;
        }
        toast.error(t('notStarted'), { description: refusal.message });
    };
}
