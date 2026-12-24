import { useCallback, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { StepDirection } from '@/components/ui/input';
import type { TypedMoney } from '@/lib/utils/typed-money';
import type { TypedNumber } from '@/lib/utils/typed-number';

interface TypedDraftRules<Typed> {
    read: (draft: string) => Typed;
    /** What the field shows for a number. */
    textOf: (value: number) => string;
    /** No answer means that there is no step from here. */
    stepFrom: (typed: Typed, direction: StepDirection) => number | null;
}

interface TypedDraftOptions {
    initial: number | null;
    /** The number pad of a phone has no minus sign. */
    inputMode: 'decimal' | 'text';
}

function directionOfKey(key: string): StepDirection | null {
    if (key === 'ArrowUp') return 'up';
    if (key === 'ArrowDown') return 'down';
    return null;
}

/**
 * The typed text of a field for a number, with the two numbers an unclear one can mean. The field
 * is a text field: a number field drops the comma of `12,50` without a word and hands over 1250.
 */
export function useTypedDraft<Typed extends TypedMoney | TypedNumber>(
    { read, textOf, stepFrom }: TypedDraftRules<Typed>,
    { initial, inputMode }: TypedDraftOptions,
) {
    const textOrEmpty = (value: number | null) => {
        if (value === null) return '';
        return textOf(value);
    };
    const [draft, setDraft] = useState(() => textOrEmpty(initial));
    const [choices, setChoices] = useState<readonly number[]>([]);

    const changeDraft = useCallback((text: string) => {
        setDraft(text);
        setChoices([]);
    }, []);

    const changeValue = (value: number | null) => changeDraft(textOrEmpty(value));

    const readDraft = (): Typed => {
        const typed = read(draft);
        if (typed.kind === 'unclear') setChoices(typed.choices);
        return typed;
    };

    const step = (direction: StepDirection) => {
        const next = stepFrom(read(draft), direction);
        if (next !== null) changeValue(next);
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
        inputMode,
        dir: 'ltr',
        value: draft,
        onChange: (event: ChangeEvent<HTMLInputElement>) => changeDraft(event.target.value),
        onKeyDown: stepByArrowKey,
    } as const;

    return { draft, changeDraft, changeValue, readDraft, choices, field, step };
}
