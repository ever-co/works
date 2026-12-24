'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function ItemsLoadFailed({ onRetry }: { onRetry: () => void }) {
    const tUi = useTranslations('common.ui');
    const tErrors = useTranslations('errors.dashboard');

    return (
        <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4"
        >
            <p className="text-sm text-red-800 dark:text-red-200">{tUi('listLoadFailed')}</p>
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
                {tErrors('tryAgain')}
            </Button>
        </div>
    );
}
