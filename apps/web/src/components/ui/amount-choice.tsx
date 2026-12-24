'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ValueChoice, type ChoiceProps } from '@/components/ui/value-choice';
import { formatMoneyCents } from '@/lib/utils/money';

interface AmountChoiceProps extends ChoiceProps {
    currency: string;
}

/** Asks which amount of money is meant. The choices are cents. */
export function AmountChoice({ currency, ...choice }: AmountChoiceProps) {
    const t = useTranslations('dashboard.settings.fleet.costCeiling');
    const locale = useLocale();
    return (
        <ValueChoice
            {...choice}
            question={t('whichAmount')}
            textOf={(cents) => formatMoneyCents(cents, currency, locale)}
            testId="amount-choice"
        />
    );
}
