import { useLocale } from 'next-intl';
import { Input } from '@/components/ui/input';
import { NumberChoice } from '@/components/ui/number-choice';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';
import { useNumberValue } from '@/lib/hooks/use-number-value';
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
    const draft = useNumberValue({
        value,
        fallback: schema.default,
        min: schema.minimum,
        max: schema.maximum,
        isWhole: isType(schema.type, 'integer'),
        onChange,
    });

    let placeholder: string | undefined;
    if (schema.default !== undefined) placeholder = numberText(Number(schema.default), locale);

    return (
        <div className="space-y-2">
            <Input
                {...draft.field}
                onBlur={() => draft.readDraft()}
                onStep={draft.step}
                required={required}
                variant="form"
                placeholder={placeholder}
                className="rtl:pr-4 rtl:pl-8 rtl:text-right"
            />
            <NumberChoice choices={draft.choices} disabled={false} onChoose={draft.choose} />
        </div>
    );
}
