import { useCallback, useState } from 'react';
import { useLocale } from 'next-intl';
import { readTypedCeiling, type TypedCeiling } from './fleet-cost-ceiling.shared';

/** The typed amount of a daily cost ceiling, with the two amounts an unclear one can mean. */
export function useCeilingDraft() {
    const locale = useLocale();
    const [draft, setDraft] = useState('');
    const [choices, setChoices] = useState<readonly number[]>([]);

    const changeDraft = useCallback((value: string) => {
        setDraft(value);
        setChoices([]);
    }, []);

    const readDraft = (): TypedCeiling => {
        const typed = readTypedCeiling(draft, locale);
        if (typed.kind === 'unclear') setChoices(typed.choices);
        return typed;
    };

    return { draft, changeDraft, readDraft, choices };
}
