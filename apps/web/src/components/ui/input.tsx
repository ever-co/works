'use client';

import { InputHTMLAttributes, useId, useRef, type Ref } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { ChevronUp, ChevronDown } from 'lucide-react';

export type StepDirection = 'up' | 'down';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
    label?: string;
    error?: string;
    helperText?: string;
    ref?: Ref<HTMLInputElement>;
    variant?: 'default' | 'form';
    /** Shows the two step buttons of a number field on a field that counts in its own way. */
    onStep?: (direction: StepDirection) => void;
}

const Input = ({
    className,
    type,
    label,
    error,
    helperText,
    id,
    variant = 'default',
    onStep,
    ...props
}: InputProps) => {
    const t = useTranslations('common.ui');
    const inputReactId = useId();
    const inputId = id || inputReactId;
    const inputRef = useRef<HTMLInputElement>(null);
    const helperId = `${inputId}-helper`;
    const isHelperShown = Boolean(helperText) && !error;
    const isNumber = type === 'number';
    const hasStepButtons = isNumber || onStep !== undefined;

    const handleStep = (direction: StepDirection) => {
        if (onStep) {
            onStep(direction);
            return;
        }
        const input = inputRef.current;
        if (!input) return;
        const step = Number(input.step) || 1;
        const current = Number(input.value) || 0;
        const min = input.min !== '' ? Number(input.min) : -Infinity;
        const max = input.max !== '' ? Number(input.max) : Infinity;
        const newValue =
            direction === 'up' ? Math.min(current + step, max) : Math.max(current - step, min);
        const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype,
            'value',
        )?.set;
        setter?.call(input, String(newValue));
        input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const inputElement = (
        <input
            ref={isNumber ? inputRef : undefined}
            type={type}
            id={inputId}
            aria-describedby={isHelperShown ? helperId : undefined}
            className={cn(
                'w-full text-sm rounded-lg transition-colors outline-none',
                'bg-card dark:bg-card-primary-dark',
                'border border-card-border dark:border-white/9',
                'text-text dark:text-text-dark placeholder-text-muted dark:placeholder-text-muted-dark',
                'focus:border-primary dark:focus:border-white/9',
                'disabled:bg-surface-tertiary dark:disabled:bg-white/9 disabled:text-text-muted dark:disabled:text-text-muted-dark disabled:cursor-not-allowed',
                // Variant-specific styles
                variant === 'form' && ['px-4 py-2'],
                variant === 'default' && [
                    'px-4 py-2',
                    'focus:ring-2 focus:ring-primary-800/20',
                    'hover:border-border-secondary dark:hover:border-border-secondary-dark',
                    'duration-200',
                ],
                error &&
                    variant === 'default' &&
                    'border-danger/50 focus:border-danger focus:ring-danger/20 dark:border-danger/50 dark:focus:border-danger',
                error &&
                    variant === 'form' &&
                    'border-danger/50 focus:border-danger dark:border-danger/50 dark:focus:border-danger',
                // After the variant padding: a later px-* would drop the room kept for the spinner.
                hasStepButtons && 'pe-8',
                isNumber &&
                    '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none',
                className,
            )}
            {...props}
        />
    );

    return (
        <div className="w-full">
            {label && (
                <label
                    htmlFor={inputId}
                    className="block text-xs font-medium text-text dark:text-text-dark mb-2"
                >
                    {label}
                </label>
            )}
            {hasStepButtons ? (
                <div className="relative">
                    {inputElement}
                    <div className="absolute end-0 inset-y-0 flex flex-col border-s border-card-border dark:border-white/9 rounded-e-lg overflow-hidden">
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-label={t('increment')}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                handleStep('up');
                            }}
                            disabled={props.disabled}
                            className={cn(
                                'flex-1 flex items-center justify-center px-1 cursor-pointer',
                                'text-text-muted dark:text-text-muted-dark',
                                'hover:bg-primary/10 hover:text-primary',
                                'disabled:opacity-40 disabled:cursor-not-allowed',
                                'transition-colors border-b border-card-border dark:border-white/9',
                            )}
                        >
                            <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-label={t('decrement')}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                handleStep('down');
                            }}
                            disabled={props.disabled}
                            className={cn(
                                'flex-1 flex items-center justify-center px-1 cursor-pointer',
                                'text-text-muted dark:text-text-muted-dark',
                                'hover:bg-primary/10 hover:text-primary',
                                'disabled:opacity-40 disabled:cursor-not-allowed',
                                'transition-colors',
                            )}
                        >
                            <ChevronDown className="w-3 h-3" />
                        </button>
                    </div>
                </div>
            ) : (
                inputElement
            )}
            {error && <p className="mt-1.5 text-sm text-danger">{error}</p>}
            {isHelperShown && (
                <p
                    id={helperId}
                    className="mt-1.5 text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {helperText}
                </p>
            )}
        </div>
    );
};

export { Input };
