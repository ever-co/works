import { useLocale } from 'next-intl';
import { Input } from '@/components/ui/input';
import { NumberChoice } from '@/components/ui/number-choice';
import type { PluginSettingsSchemaProperty } from '@/lib/api/plugins';
import { useNumberDraft } from '@/lib/hooks/use-number-draft';
import { useOutsideValue } from '@/lib/hooks/use-outside-value';
import { numberText, readTypedNumber, withPossibleReading } from '@/lib/utils/typed-number';
import { UnreadableNumber } from './unreadable-number';
import { isType } from './utils';

interface PluginNumberFieldProps {
    schema: PluginSettingsSchemaProperty;
    value: unknown;
    required?: boolean;
    onChange: (value: unknown) => void;
}

/** The stored number, or the default of the plugin while nothing is set. */
function shownNumber(value: unknown, fallback: unknown): number | null {
    const shown = value === undefined ? fallback : value;
    if (shown === null || shown === undefined || shown === '') return null;
    const number = Number(shown);
    if (!Number.isFinite(number)) return null;
    return number;
}

function unreadableText(value: unknown): string | undefined {
    if (value instanceof UnreadableNumber) return value.text;
    return undefined;
}

/**
 * A number setting of a plugin. It hands over `null` for an empty field and an
 * `UnreadableNumber` for a text that is not one number.
 */
export function PluginNumberField({ schema, value, required, onChange }: PluginNumberFieldProps) {
    const locale = useLocale();
    const isWhole = isType(schema.type, 'integer');
    const { minimum: min = -Infinity, maximum: max = Infinity } = schema;

    const isPossible = (number: number) => {
        const isInside = number >= min && number <= max;
        const hasAllowedDecimals = !isWhole || Number.isInteger(number);
        return isInside && hasAllowedDecimals;
    };

    const settingOf = (text: string): unknown => {
        const typed = withPossibleReading(readTypedNumber(text, locale), isPossible);
        if (typed.kind === 'empty') return null;
        const isReadable = typed.kind === 'number' && (!isWhole || Number.isInteger(typed.value));
        if (!isReadable) return new UnreadableNumber(text);
        return typed.value;
    };

    const draft = useNumberDraft({
        initial: shownNumber(value, schema.default),
        initialText: unreadableText(value),
        min,
        max,
        isPossible,
        onEdit: (text) => {
            const setting = settingOf(text);
            handOver(setting);
            onChange(setting);
        },
    });
    const handOver = useOutsideValue(value, (next) => {
        const text = unreadableText(next);
        if (text === undefined) draft.changeValue(shownNumber(next, schema.default));
        else draft.changeDraft(text);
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
