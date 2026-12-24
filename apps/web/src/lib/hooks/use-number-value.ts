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
    /** The field takes no decimals. */
    isWhole?: boolean;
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

/** The draft of a number field whose value is kept by the form around it. */
export function useNumberValue({
    value,
    fallback,
    min = -Infinity,
    max = Infinity,
    isWhole = false,
    onChange,
}: NumberValueOptions) {
    const draft = useNumberDraft({
        initial: shownNumber(value, fallback),
        min,
        max,
        isWhole,
        isPossible: (number) => number >= min && number <= max,
        onEdit: (text, typed) => {
            const next = fieldNumber(text, typed);
            handOver(next);
            onChange(next);
        },
    });
    const handOver = useOutsideValue(value, (next) =>
        draft.changeValue(shownNumber(next, fallback)),
    );

    return draft;
}
