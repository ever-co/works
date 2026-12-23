import { useCallback, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useLocale } from 'next-intl';
import {
    moneyDraftText,
    readTypedMoney,
    steppedCents,
    type PlainAmountReader,
    type TypedMoney,
} from '@/lib/utils/typed-money';

interface MoneyDraftOptions {
    /** The stored amount the field starts with. */
    initialCents?: number | null;
    /** The smallest amount the arrow keys reach. */
    minCents?: number;
    /** `0` shows 50 dollars as `50`. */
    minimumDecimals?: number;
}

function stepOfKey(key: string): 1 | -1 | null {
    if (key === 'ArrowUp') return 1;
    if (key === 'ArrowDown') return -1;
    return null;
}

/**
 * The typed amount of a money field, with the two amounts an unclear one can mean. The field is a
 * text field: a number field drops the comma of `12,50` without a word and hands over 1250.
 */
export function useMoneyDraft(
    readPlain: PlainAmountReader,
    { initialCents = null, minCents = 1, minimumDecimals = 2 }: MoneyDraftOptions = {},
) {
    const locale = useLocale();
    const textOf = (cents: number | null) => {
        if (cents === null) return '';
        return moneyDraftText(cents, locale, minimumDecimals);
    };
    const [draft, setDraft] = useState(() => textOf(initialCents));
    const [choices, setChoices] = useState<readonly number[]>([]);

    const changeDraft = useCallback((value: string) => {
        setDraft(value);
        setChoices([]);
    }, []);

    const changeCents = (cents: number | null) => changeDraft(textOf(cents));

    const readDraft = (): TypedMoney => {
        const typed = readTypedMoney(draft, locale, readPlain);
        if (typed.kind === 'unclear') setChoices(typed.choices);
        return typed;
    };

    /** Up and Down change the amount by one cent, as they do in a number field. */
    const stepByArrowKey = (event: KeyboardEvent<HTMLInputElement>) => {
        const step = stepOfKey(event.key);
        const isChoosingCharacters = event.nativeEvent.isComposing;
        if (step === null || isChoosingCharacters) return;
        event.preventDefault();
        const typed = readTypedMoney(draft, locale, readPlain);
        const cents = steppedCents(typed, step, minCents);
        if (cents !== null) changeCents(cents);
    };

    const field = {
        type: 'text',
        inputMode: 'decimal',
        dir: 'ltr',
        value: draft,
        onChange: (event: ChangeEvent<HTMLInputElement>) => changeDraft(event.target.value),
        onKeyDown: stepByArrowKey,
    } as const;

    return { draft, changeDraft, changeCents, readDraft, choices, field };
}
