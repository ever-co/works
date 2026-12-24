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
    /** The number the field takes instead of one outside its limits, shown while it is typed. */
    limit?: (value: number) => number;
}

interface TypedDraftOptions<Typed> {
    initial: number | null;
    /** What the person typed before the field was taken off the page, shown in place of `initial`. */
    initialText?: string;
    /** The number pad of a phone has no minus sign. */
    inputMode: 'decimal' | 'text';
    /** Hears every text the person types, steps to or picks, with what it means. */
    onEdit?: (text: string, typed: Typed) => void;
}

function clearValue(typed: TypedMoney | TypedNumber): number | null {
    if (typed.kind === 'amount') return typed.cents;
    if (typed.kind === 'number') return typed.value;
    return null;
}

const NO_LIMIT = (value: number) => value;

/** The way an arrow key steps in a number field. */
export function directionOfKey(key: string): StepDirection | null {
    if (key === 'ArrowUp') return 'up';
    if (key === 'ArrowDown') return 'down';
    return null;
}

/**
 * The typed text of a field for a number, with the two numbers an unclear one can mean. The field
 * is a text field: a number field drops the comma of `12,50` without a word and hands over 1250.
 */
export function useTypedDraft<Typed extends TypedMoney | TypedNumber>(
    { read, textOf, stepFrom, limit = NO_LIMIT }: TypedDraftRules<Typed>,
    { initial, initialText, inputMode, onEdit }: TypedDraftOptions<Typed>,
) {
    const textOrEmpty = (value: number | null) => {
        if (value === null) return '';
        return textOf(value);
    };
    const [draft, setDraft] = useState(() => initialText ?? textOrEmpty(initial));
    const [choices, setChoices] = useState<readonly number[]>([]);

    const changeDraft = useCallback((text: string) => {
        setDraft(text);
        setChoices([]);
    }, []);

    const changeValue = (value: number | null) => changeDraft(textOrEmpty(value));

    const editDraft = (text: string) => {
        changeDraft(text);
        onEdit?.(text, read(text));
    };

    const typeDraft = (text: string) => {
        const value = clearValue(read(text));
        const isOutside = value !== null && limit(value) !== value;
        if (isOutside) editDraft(textOf(limit(value)));
        else editDraft(text);
    };

    /** Takes the reading that was picked, within the limits of the field. */
    const choose = (value: number) => editDraft(textOf(limit(value)));

    const readDraft = (): Typed => {
        const typed = read(draft);
        if (typed.kind === 'unclear') setChoices(typed.choices);
        return typed;
    };

    /** Writes a clear number the way it is saved, for the moment the person leaves the field. */
    const settle = () => {
        const value = clearValue(read(draft));
        if (value === null) return;
        const settled = textOf(value);
        if (settled !== draft) editDraft(settled);
    };

    const step = (direction: StepDirection) => {
        const next = stepFrom(read(draft), direction);
        if (next !== null) editDraft(textOf(limit(next)));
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
        onChange: (event: ChangeEvent<HTMLInputElement>) => typeDraft(event.target.value),
        onKeyDown: stepByArrowKey,
    } as const;

    return { draft, changeDraft, changeValue, choose, readDraft, settle, choices, field, step };
}
