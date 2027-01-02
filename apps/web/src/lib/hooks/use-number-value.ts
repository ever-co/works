import { useNumberDraft } from '@/lib/hooks/use-number-draft';
import { useOutsideValue } from '@/lib/hooks/use-outside-value';
import type { TypedNumber } from '@/lib/utils/typed-number';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

/** `null` is an empty field, an `UnreadableNumber` a text that is not one number. */
export type FieldNumber = number | null | UnreadableNumber;

interface NumberValueOptions {
    value: unknown;
    /** The number the field shows while no value is set. */
    fallback?: unknown;
    min?: number;
    max?: number;
    /** What one step of the arrows adds. */
    step?: number;
    /** The field takes no decimals. */
    isWhole?: boolean;
    /** When the person leaves the field, a number outside the limits becomes the nearest one inside. */
    staysInside?: boolean;
    onChange: (value: FieldNumber) => void;
}

function shownNumber(value: unknown, fallback: unknown): number | null {
    const shown = value === undefined ? fallback : value;
    if (shown === null || shown === undefined || shown === '') return null;
    const number = Number(shown);
    if (!Number.isFinite(number)) return null;
    return number;
}

function fieldNumber(text: string, typed: TypedNumber): FieldNumber {
    if (typed.kind === 'empty') return null;
    if (typed.kind === 'number') return typed.value;
    return new UnreadableNumber(text);
}

function unreadableText(value: unknown): string | undefined {
    if (value instanceof UnreadableNumber) return value.text;
    return undefined;
}

/** The draft of a number field whose value is kept by the form around it. */
export function useNumberValue({
    value,
    fallback,
    min = -Infinity,
    max = Infinity,
    step,
    isWhole = false,
    staysInside = false,
    onChange,
}: NumberValueOptions) {
    const draft = useNumberDraft({
        initial: shownNumber(value, fallback),
        initialText: unreadableText(value),
        min,
        max,
        step,
        isWhole,
        isPossible: (number) => number >= min && number <= max,
        onEdit: (text, typed) => {
            const next = fieldNumber(text, typed);
            handOver(next);
            onChange(next);
        },
    });
    const handOver = useOutsideValue(value, (next) => {
        const text = unreadableText(next);
        if (text === undefined) draft.changeValue(shownNumber(next, fallback));
        else draft.changeDraft(text);
    });

    const inside = (number: number) => Math.min(max, Math.max(min, number));

    /** For the moment the person leaves the field: shows the number it took, or asks. */
    const leave = () => {
        const typed = draft.readDraft();
        const isOutside = typed.kind === 'number' && inside(typed.value) !== typed.value;
        if (staysInside && isOutside) {
            draft.choose(inside(typed.value));
            return;
        }
        if (isWhole) draft.settle();
    };

    return { ...draft, leave };
}
