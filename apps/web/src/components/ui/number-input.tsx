'use client';

import { Input, type InputProps } from '@/components/ui/input';
import { NumberChoice } from '@/components/ui/number-choice';
import { useNumberValue, type FieldNumber } from '@/lib/hooks/use-number-value';
import { cn } from '@/lib/utils/cn';

type NumberProp = 'type' | 'value' | 'min' | 'max' | 'onChange' | 'onBlur' | 'onStep';

interface NumberInputProps extends Omit<InputProps, NumberProp> {
    value: unknown;
    /** The number the field shows while no value is set. */
    fallback?: unknown;
    min?: number;
    max?: number;
    /** The field takes no decimals. */
    isWhole?: boolean;
    onChange: (value: FieldNumber) => void;
}

/** A field for a number the way the page writes it. It asks when a text can be two numbers. */
export function NumberInput({
    value,
    fallback,
    min,
    max,
    isWhole,
    onChange,
    className,
    ...input
}: NumberInputProps) {
    const draft = useNumberValue({ value, fallback, min, max, isWhole, onChange });
    return (
        <div className="space-y-2">
            <Input
                {...input}
                {...draft.field}
                onBlur={draft.leave}
                onStep={draft.step}
                className={cn('rtl:pr-4 rtl:pl-8 rtl:text-right', className)}
            />
            <NumberChoice
                choices={draft.choices}
                disabled={input.disabled ?? false}
                onChoose={draft.choose}
            />
        </div>
    );
}
