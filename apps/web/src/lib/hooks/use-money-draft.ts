import { useCallback, useState } from 'react';
import { useLocale } from 'next-intl';
import { readTypedMoney, type PlainAmountReader, type TypedMoney } from '@/lib/utils/typed-money';

/** The typed amount of a money field, with the two amounts an unclear one can mean. */
export function useMoneyDraft(readPlain: PlainAmountReader, initialDraft = '') {
    const locale = useLocale();
    const [draft, setDraft] = useState(initialDraft);
    const [choices, setChoices] = useState<readonly number[]>([]);

    const changeDraft = useCallback((value: string) => {
        setDraft(value);
        setChoices([]);
    }, []);

    const readDraft = (): TypedMoney => {
        const typed = readTypedMoney(draft, locale, readPlain);
        if (typed.kind === 'unclear') setChoices(typed.choices);
        return typed;
    };

    return { draft, changeDraft, readDraft, choices };
}
