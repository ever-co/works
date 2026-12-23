import { useCallback, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useLocale } from 'next-intl';
import type { StepDirection } from '@/components/ui/input';
import {
    moneyDraftText,
    readTypedMoney,
    steppedCents,
    type TypedMoney,
} from '@/lib/utils/typed-money';
import type { PlainNumberReader } from '@/lib/utils/typed-number';

interface MoneyDraftOptions {
    /** The currency of the amount, whose sign the field takes too. */
    currency?: string;
    /** The stored amount the field starts with. */
    initialCents?: number | null;
    /** The smallest amount the arrow keys reach. */
    minCents?: number;
    /** `0` shows 50 dollars as `50`. */
    minimumDecimals?: number;
}

const CENTS_OF_A_STEP = { up: 1, down: -1 } as const;

function directionOfKey(key: string): StepDirection | null {
    if (key === 'ArrowUp') return 'up';
    if (key === 'ArrowDown') return 'down';
    return null;
}

/**
 * The typed amount of a money field, with the two amounts an unclear one can mean. The field is a
 * text field: a number field drops the comma of `12,50` without a word and hands over 1250.
 */
export function useMoneyDraft(
    readPlain: PlainNumberReader,
    {
        currency = 'usd',
        initialCents = null,
        minCents = 1,
        minimumDecimals = 2,
    }: MoneyDraftOptions = {},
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
        const typed = readTypedMoney(draft, locale, readPlain, currency);
        if (typed.kind === 'unclear') setChoices(typed.choices);
        return typed;
    };

    /** One cent up or down, as in a number field. */
    const step = (direction: StepDirection) => {
        const typed = readTypedMoney(draft, locale, readPlain, currency);
        const cents = steppedCents(typed, CENTS_OF_A_STEP[direction], minCents);
        if (cents !== null) changeCents(cents);
    };

    const stepByArrowKey = (event: KeyboardEvent<HTMLInputElement>) => {
        const direction = directionOfKey(event.key);
        const isChoosingCharacters = event.nativeEvent.isComposing;
        if (direction === null || isChoosingCharacters) return;
        event.preventDefault();
        step(direction);
    };

    const field = {
        type: 'text',
        inputMode: 'decimal',
        dir: 'ltr',
        value: draft,
        onChange: (event: ChangeEvent<HTMLInputElement>) => changeDraft(event.target.value),
        onKeyDown: stepByArrowKey,
    } as const;

    return { draft, changeDraft, changeCents, readDraft, choices, field, step };
}
