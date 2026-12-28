'use client';

import { useTranslations } from 'next-intl';
import type { ItemRunRefusal } from '@/app/actions/dashboard/item-runs';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';

/** Why a run over the items did not start, with the way to what helps. */
export function ItemRunRefusalNote({
    refusal,
    workId,
}: {
    refusal: ItemRunRefusal;
    workId: string;
}) {
    const t = useTranslations('dashboard.workDetail.items.runs');

    return (
        <div role="alert" className="space-y-3 text-sm text-text dark:text-text-dark">
            {refusal.reason === 'busy' && (
                <>
                    <p>{t('busy')}</p>
                    <Button
                        variant="secondary"
                        size="sm"
                        href={ROUTES.DASHBOARD_WORK_ACTIVITY(workId)}
                    >
                        {t('openActivity')}
                    </Button>
                </>
            )}
            {refusal.reason === 'no-screenshot-plugin' && (
                <>
                    <p>{t('noScreenshotPlugin')}</p>
                    <Button
                        variant="secondary"
                        size="sm"
                        href={ROUTES.DASHBOARD_WORK_PLUGINS(workId)}
                    >
                        {t('openPlugins')}
                    </Button>
                </>
            )}
            {refusal.reason === 'other' && (
                <>
                    <p>{t('notStarted')}</p>
                    {refusal.message && (
                        <p
                            dir="auto"
                            className="break-words text-text-secondary dark:text-text-secondary-dark"
                        >
                            {refusal.message}
                        </p>
                    )}
                </>
            )}
        </div>
    );
}
