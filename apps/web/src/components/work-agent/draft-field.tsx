import { useId, type ComponentProps, type ReactNode } from 'react';
import { Input, type StepDirection } from '@/components/ui/input';

interface DraftFieldProps {
    label: string;
    field: Omit<ComponentProps<'input'>, 'onBlur'>;
    onLeave: () => void;
    onStep: (direction: StepDirection) => void;
    /** The question about an unclear number. */
    children?: ReactNode;
}

/** A field of the Work Agent settings for a number the way the page writes it. */
export function DraftField({ label, field, onLeave, onStep, children }: DraftFieldProps) {
    const id = useId();
    return (
        <div className="space-y-2">
            <div className="space-y-1.5">
                <label htmlFor={id} className="text-xs text-text-muted dark:text-text-muted-dark">
                    {label}
                </label>
                <Input
                    {...field}
                    id={id}
                    variant="form"
                    onBlur={onLeave}
                    onStep={onStep}
                    className="h-9 border-border dark:border-border-dark focus:border-border dark:focus:border-border-dark bg-background dark:bg-background-dark px-3 py-0 pe-8 focus:ring-2 focus:ring-primary/25 rtl:pr-3 rtl:pl-8 rtl:text-right"
                />
            </div>
            {children}
        </div>
    );
}
