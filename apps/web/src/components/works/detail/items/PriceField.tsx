'use client';

import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';

interface PriceFieldProps {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
}

/** The price of a product, as the text its store shows. */
export function PriceField({ value, onChange, disabled }: PriceFieldProps) {
    const t = useTranslations('dashboard.workDetail.items.price');

    return (
        <Input
            label={t('label')}
            helperText={t('help')}
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={t('placeholder')}
            maxLength={40}
            variant="form"
            disabled={disabled}
        />
    );
}
