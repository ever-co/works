'use client';

import * as React from 'react';
import { cn } from '@/lib/utils/cn';

export interface SwitchProps {
    checked?: boolean;
    onChange?: (checked: boolean) => void;
    disabled?: boolean;
    label?: string;
    helperText?: string;
    className?: string;
    /** Names the switch for a screen reader where no `label` is shown. */
    'aria-label'?: string;
    /** Forwarded onto the inner `role="switch"` button so tests can target the
     *  actual interactive control (the props interface is closed — without an
     *  explicit passthrough a hyphenated attribute never reaches the DOM). */
    'data-testid'?: string;
}

// The track lays its knob out from the inline start, so in a right-to-left
// page the knob starts at the right edge and has to slide the other way.
const KNOB_ON = 'translate-x-[19px] rtl:-translate-x-[19px]';
const KNOB_OFF = 'translate-x-[3px] rtl:-translate-x-[3px]';

function knobPosition(checked: boolean): string {
    if (checked) {
        return KNOB_ON;
    }
    return KNOB_OFF;
}

const Switch = React.forwardRef<HTMLDivElement, SwitchProps>(
    (
        {
            checked = false,
            onChange,
            disabled = false,
            label,
            helperText,
            className,
            'aria-label': ariaLabel,
            'data-testid': dataTestId,
        },
        ref,
    ) => {
        const handleClick = () => {
            if (!disabled && onChange) {
                onChange(!checked);
            }
        };

        const handleKeyDown = (e: React.KeyboardEvent) => {
            if (!disabled && onChange && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onChange(!checked);
            }
        };

        return (
            <div className={cn('flex items-center space-x-3 mt-2', className)} ref={ref}>
                <button
                    type="button"
                    role="switch"
                    aria-label={ariaLabel}
                    data-testid={dataTestId}
                    aria-checked={checked}
                    aria-label={ariaLabel}
                    disabled={disabled}
                    onClick={handleClick}
                    onKeyDown={handleKeyDown}
                    className={cn(
                        'relative inline-flex h-5 w-9 items-center rounded-full transition-colors',
                        'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
                        'focus:ring-offset-background dark:focus:ring-offset-background-dark',
                        checked
                            ? 'bg-primary-500 dark:bg-primary-500'
                            : 'bg-gray-300 dark:bg-gray-600',
                        disabled && 'cursor-not-allowed opacity-50',
                    )}
                >
                    <span
                        className={cn(
                            'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                            knobPosition(checked),
                        )}
                    />
                </button>
                {(label || helperText) && (
                    <div className="flex-1">
                        {label && (
                            <label className="block text-sm font-medium text-text dark:text-text-dark">
                                {label}
                            </label>
                        )}
                        {helperText && (
                            <p className="text-xs text-text-secondary dark:text-text-secondary-dark mt-1">
                                {helperText}
                            </p>
                        )}
                    </div>
                )}
            </div>
        );
    },
);
Switch.displayName = 'Switch';

export { Switch };
