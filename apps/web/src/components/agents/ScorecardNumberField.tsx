import { useId } from 'react';
import { NumberInput } from '@/components/ui/number-input';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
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
    return (
        <div className="space-y-1.5">
            <label htmlFor={id} className="block text-xs font-medium text-text dark:text-text-dark">
                {label}
            </label>
            <NumberInput
                id={id}
                value={value}
                onChange={onChange}
                className={cn(className, 'pe-8 rtl:pr-2.5')}
            />
        </div>
    );
}
