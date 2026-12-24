import { useLocale } from 'next-intl';
import {
    numberDraftText,
    readTypedNumber,
    readWholeNumber,
    steppedNumber,
    withPossibleReading,
    type TypedNumber,
} from '@/lib/utils/typed-number';
import { useTypedDraft } from './use-typed-draft';

const SIGN_OF_A_STEP = { up: 1, down: -1 } as const;

interface NumberDraftOptions {
    /** What the number counts. It may be typed next to it. */
    unit?: string;
    /** The number the field starts with. */
    initial?: number | null;
    /** What the person typed before the field was taken off the page, shown in place of `initial`. */
    initialText?: string;
    /** The smallest number the arrow keys reach. */
    min?: number;
    /** The largest number the arrow keys reach. */
    max?: number;
    /** What one step of the arrow keys adds. */
    step?: number;
    /** A number outside `min` and `max` becomes the nearest one inside while it is typed. */
    staysInside?: boolean;
    /** The field takes no decimals. */
    isWhole?: boolean;
    /** Which numbers the field can take. `1.234` is the thousand where 1.234 is not one of them. */
    isPossible?: (value: number) => boolean;
    onEdit?: (text: string, typed: TypedNumber) => void;
}

const EVERY_NUMBER = () => true;

/** The typed number of a field that is not an amount of money. */
export function useNumberDraft({
    unit = '',
    initial = null,
    initialText,
    min = -Infinity,
    max = Infinity,
    step = 1,
    staysInside = false,
    isWhole = false,
    isPossible = EVERY_NUMBER,
    onEdit,
}: NumberDraftOptions = {}) {
    const locale = useLocale();
    const inputMode = min < 0 ? 'text' : 'decimal';
    const read = (draft: string): TypedNumber => {
        if (isWhole) return readWholeNumber(draft, locale, unit);
        return withPossibleReading(readTypedNumber(draft, locale, unit), isPossible);
    };
    const inside = (value: number) => Math.min(max, Math.max(min, value));
    return useTypedDraft<TypedNumber>(
        {
            read,
            textOf: (value) => numberDraftText(value, locale),
            stepFrom: (typed, direction) => {
                const next = steppedNumber(typed, SIGN_OF_A_STEP[direction] * step, min);
                if (next === null) return null;
                return Math.min(max, next);
            },
            limit: staysInside ? inside : undefined,
        },
        { initial, initialText, inputMode, onEdit },
    );
}

export type NumberDraft = ReturnType<typeof useNumberDraft>;
