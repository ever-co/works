'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';

/** One part of the screen that could not be read. The parts around it stay. */
export function SafetyPanelError({ message, onRetry }: { message: string; onRetry?: () => void }) {
    const t = useTranslations('dashboard.settings.safety');
    const router = useRouter();
    const retry = onRetry ?? (() => router.refresh());

    return (
        <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/20 bg-warning/10 px-4 py-3 text-sm text-text dark:text-text-dark"
        >
            <p className="min-w-0 flex-1 basis-56">{message}</p>
            <Button size="sm" variant="secondary" onClick={retry}>
                {t('retry')}
            </Button>
        </div>
    );
}
