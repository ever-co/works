'use client';

import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';

/** The rungs could not be read, so the platform stops everything that changes something. */
export function SafeModeBanner() {
    const t = useTranslations('dashboard.settings.safety');
    const router = useRouter();

    return (
        <div
            role="alert"
            data-testid="safety-safe-mode"
            className="flex flex-wrap items-start gap-3 rounded-lg border border-warning/20 bg-warning/10 px-4 py-3 text-sm text-text dark:text-text-dark"
        >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="min-w-0 flex-1 basis-56">{t('safeMode')}</p>
            <Button size="sm" variant="secondary" onClick={() => router.refresh()}>
                {t('retry')}
            </Button>
        </div>
    );
}
