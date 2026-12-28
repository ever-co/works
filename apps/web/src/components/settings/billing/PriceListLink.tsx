'use client';

import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

export function PriceListLink({ testId }: { testId: string }) {
    const t = useTranslations('dashboard.settings.creditPriceList');
    return (
        <Link
            href={ROUTES.DASHBOARD_SETTINGS_PRICE_LIST}
            data-testid={testId}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
            {t('link')}
            <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
        </Link>
    );
}
