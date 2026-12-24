'use client';

import type { KeyboardEvent } from 'react';
import { Input, type InputProps, type StepDirection } from '@/components/ui/input';
import { directionOfKey } from '@/lib/hooks/use-typed-draft';
import { cn } from '@/lib/utils/cn';
import { steppedDigits } from '@/lib/utils/stepped-digits';

/** The step buttons stand on the right, or on the left of an Arabic or Hebrew page. */
const ROOM_FOR_STEPS = 'pe-8 rtl:pr-2 rtl:pl-8 rtl:text-right';

interface DigitsInputProps extends Omit<InputProps, 'type' | 'value' | 'onChange' | 'onStep'> {
    value: string;
    min: number;
    max: number;
    onChange: (text: string) => void;
}

/**
 * A field for a small whole number whose form keeps the text and says what is wrong with it. A
 * number field would drop the comma of `1,5` without a word and hand over 15.
 */
export function DigitsInput({ value, min, max, onChange, className, ...input }: DigitsInputProps) {
    const step = (direction: StepDirection) => {
        onChange(steppedDigits(value, direction, { min, max }));
    };

    const stepWithArrowKeys = (event: KeyboardEvent) => {
        const direction = directionOfKey(event.key);
        if (direction === null) return;
        event.preventDefault();
        step(direction);
    };

    return (
        <Input
            {...input}
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={stepWithArrowKeys}
            onStep={step}
            className={cn(className, ROOM_FOR_STEPS)}
        />
    );
}
