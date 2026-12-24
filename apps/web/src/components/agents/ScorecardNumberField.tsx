import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { NumberChoice } from '@/components/ui/number-choice';
import { useNumberValue, type FieldNumber } from '@/lib/hooks/use-number-value';
import { cn } from '@/lib/utils/cn';

interface ScorecardNumberFieldProps {
    label: string;
    value: FieldNumber;
    className: string;
    onChange: (value: FieldNumber) => void;
}

export function ScorecardNumberField({
    label,
    value,
    className,
    onChange,
}: ScorecardNumberFieldProps) {
    const id = useId();
    const draft = useNumberValue({ value, onChange });
    return (
        <div className="space-y-1.5">
            <label htmlFor={id} className="block text-xs font-medium text-text dark:text-text-dark">
                {label}
            </label>
            <Input
                {...draft.field}
                id={id}
                onBlur={draft.leave}
                onStep={draft.step}
                className={cn(className, 'pe-8 rtl:pr-2.5 rtl:pl-8 rtl:text-right')}
            />
            <NumberChoice choices={draft.choices} disabled={false} onChoose={draft.choose} />
        </div>
    );
}
