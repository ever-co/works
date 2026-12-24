import { useLocale } from 'next-intl';
import {
    numberDraftText,
    readTypedNumber,
    steppedNumber,
    type TypedNumber,
} from '@/lib/utils/typed-number';
import { useTypedDraft } from './use-typed-draft';

const STEP = { up: 1, down: -1 } as const;

interface NumberDraftOptions {
    /** What the number counts. It may be typed next to it. */
    unit?: string;
    /** The smallest number the arrow keys reach. */
    min?: number;
}

/** The typed number of a field whose unit is not always money. It starts empty, one step is one. */
export function useNumberDraft({ unit = '', min = -Infinity }: NumberDraftOptions = {}) {
    const locale = useLocale();
    const inputMode = min < 0 ? 'text' : 'decimal';
    return useTypedDraft<TypedNumber>(
        {
            read: (draft) => readTypedNumber(draft, locale, unit),
            textOf: (value) => numberDraftText(value, locale),
            stepFrom: (typed, direction) => steppedNumber(typed, STEP[direction], min),
        },
        { initial: null, inputMode },
    );
}
