'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { formatMoneyCents } from '@/lib/utils/money';

const EXAMPLE_PRICE_CENTS = 2_400;

interface PriceFieldProps {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
}

/** The price of a product, as the text its store shows. */
export function PriceField({ value, onChange, disabled }: PriceFieldProps) {
    const t = useTranslations('dashboard.workDetail.items.price');
    const locale = useLocale();
    const amount = formatMoneyCents(EXAMPLE_PRICE_CENTS, 'usd', locale);

    return (
        <Input
            label={t('label')}
            helperText={t('help', { amount })}
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={t('placeholder', { amount })}
            maxLength={40}
            variant="form"
            disabled={disabled}
        />
    );
}
