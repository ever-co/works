import { useLocale } from 'next-intl';
import { NumberInput } from '@/components/ui/number-input';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';
import { numberText } from '@/lib/utils/typed-number';
import { isType } from './utils';

interface PluginNumberFieldProps {
    schema: PluginSettingsSchemaProperty;
    value: unknown;
    required?: boolean;
    onChange: (value: unknown) => void;
}

/**
 * A number setting of a plugin. It hands over `null` for an empty field and an
 * `UnreadableNumber` for a text that is not one number.
 */
export function PluginNumberField({ schema, value, required, onChange }: PluginNumberFieldProps) {
    const locale = useLocale();

    let placeholder: string | undefined;
    if (schema.default !== undefined) placeholder = numberText(Number(schema.default), locale);

    return (
        <NumberInput
            value={value}
            fallback={schema.default}
            min={schema.minimum}
            max={schema.maximum}
            isWhole={isType(schema.type, 'integer')}
            onChange={onChange}
            required={required}
            variant="form"
            placeholder={placeholder}
        />
    );
}
