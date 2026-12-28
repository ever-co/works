import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { creditsAPI } from '@/lib/api/credits';
import type { CreditsPricing } from '@/lib/api/credits.shared';
import { CreditPriceList } from '@/components/settings/billing/CreditPriceList';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.settings.creditPriceList');
    return { title: t('title') };
}

/**
 * What a credit buys (AW-17 §6.4). Read-only: it needs no payment provider and offers no purchase.
 */
export default async function CreditPriceListPage() {
    const pricing = await creditsAPI.pricing().catch((): CreditsPricing | null => null);

    return <CreditPriceList pricing={pricing} />;
}
