'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { examplePrice } from '@/lib/utils/example-price';

interface PriceFieldProps {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
}

/** The price of a product, as the text its store shows. */
export function PriceField({ value, onChange, disabled }: PriceFieldProps) {
    const t = useTranslations('dashboard.workDetail.items.price');
    const locale = useLocale();
    const amount = examplePrice(locale);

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
