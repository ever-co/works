'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatCentsPerCredit } from '@/lib/api/billing.shared';
import type { PaygTier } from '@/lib/api/credits.shared';

/** The graduated pay-as-you-go rates, one line per step. */
export function PaygTierList({ tiers, testId }: { tiers: readonly PaygTier[]; testId: string }) {
    const t = useTranslations('dashboard.settings.billing.payg');
    const locale = useLocale();
    const countText = (count: number) => count.toLocaleString(locale);

    return (
        <ul
            className="mt-1 space-y-0.5 text-xs text-text-muted dark:text-text-muted-dark"
            data-testid={testId}
        >
            {tiers.map((tier, index) => {
                const from = index === 0 ? 1 : (tiers[index - 1].upTo ?? 0) + 1;
                return (
                    <li key={`${tier.upTo ?? 'inf'}-${tier.centsPerCredit}`}>
                        {tier.upTo === null
                            ? t('tierRowOpen', { from: countText(from) })
                            : t('tierRow', {
                                  from: countText(from),
                                  to: countText(tier.upTo),
                              })}
                        {' — '}
                        {t('perCredit', {
                            rate: formatCentsPerCredit(tier.centsPerCredit, locale),
                        })}
                    </li>
                );
            })}
        </ul>
    );
}
