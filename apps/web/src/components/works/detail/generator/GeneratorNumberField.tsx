import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { NumberInput } from '@/components/ui/number-input';
import type { FormFieldDefinition } from '@/lib/api/types-only';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { numberText } from '@/lib/utils/typed-number';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { takesDecimals } from './takes-decimals';

interface GeneratorNumberFieldProps {
    field: FormFieldDefinition;
    value: unknown;
    onChange: (value: FieldNumber) => void;
}

/** Why the form cannot be sent with this number, or an empty text. */
function useRefusal({ label, validation }: FormFieldDefinition, value: unknown): string {
    const t = useTranslations('dashboard');
    const locale = useLocale();
    const { min = -Infinity, max = Infinity } = validation ?? {};
    const isOutside = typeof value === 'number' && (value < min || value > max);
    const hasBothLimits = Number.isFinite(min) && Number.isFinite(max);

    if (isOutside && hasBothLimits) {
        return t('settings.workAgent.toasts.numberNeeded', {
            field: label,
            min: numberText(min, locale),
            max: numberText(max, locale),
        });
    }
    const isUnreadable = value instanceof UnreadableNumber;
    if (isOutside || isUnreadable) return t('plugins.invalidNumbers', { fields: label });
    return '';
}

/** A number of the generation form. An emptied one leaves the choice to the pipeline. */
export function GeneratorNumberField({ field, value, onChange }: GeneratorNumberFieldProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const { min, max, required } = field.validation ?? {};
    const refusal = useRefusal(field, value);

    // The browser holds the form back and shows the reason at the field, as it does for a number field.
    useEffect(() => inputRef.current?.setCustomValidity(refusal), [refusal]);

    return (
        <NumberInput
            ref={inputRef}
            label={field.label}
            value={value}
            fallback={field.defaultValue}
            min={min}
            max={max}
            isWhole={!takesDecimals(field)}
            onChange={onChange}
            placeholder={field.placeholder}
            helperText={field.description}
            required={required}
            variant="form"
        />
    );
}
