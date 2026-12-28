'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { showChecklist } from '@/app/actions/onboarding/checklist';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

/** Shows the "Get set up" card again after it was hidden or dismissed, and goes to it. */
export function useBringBackChecklist(): () => Promise<void> {
    const t = useTranslations('dashboard.header.help.setUp');
    const router = useRouter();

    return useCallback(async () => {
        const result = await showChecklist().catch(() => null);
        if (!result?.success) {
            toast.error(t('failed'));
            return;
        }
        router.push(ROUTES.DASHBOARD);
        router.refresh();
    }, [router, t]);
}
