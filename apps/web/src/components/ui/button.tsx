'use client';

import * as React from 'react';
import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Link } from '@/i18n/navigation';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'unstyled';
    size?: 'sm' | 'md' | 'lg' | 'icon';
    fullWidth?: boolean;
    /** Draws the one child, a link for example, as the button itself. */
    asChild?: boolean;
    href?: string;
    loading?: boolean;
    target?: string;
    rel?: string;
}

type ButtonLinkProps = {
    href: string;
    className?: string;
    target?: string;
    rel?: string;
    children?: ReactNode;
};

const LinkComponent = Link as unknown as React.ComponentType<ButtonLinkProps>;

/**
 * Colour tokens per variant. Radius, sizing, focus, and disabled
 * treatment live in the shared base classes below so every variant
 * renders the same control shape — heights and focus ring match the
 * Input/Select primitives (h-8/h-9, focus-visible ring), with a
 * slightly tighter rounded-md radius for buttons.
 */
const buttonVariants = {
    primary:
        'bg-button-primary dark:bg-button-primary-dark hover:bg-button-primary-hover dark:hover:bg-button-primary-hover-dark text-button-primary-foreground dark:text-button-primary-foreground-dark',
    secondary:
        'bg-button-primary dark:bg-button-primary-dark hover:bg-button-primary-hover dark:hover:bg-button-primary-hover-dark border border-border dark:border-border-dark text-button-primary-foreground dark:text-button-primary-foreground-dark',
    ghost: 'bg-transparent hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark text-text dark:text-text-dark',
    danger: 'bg-danger hover:bg-danger/90 text-white',
    unstyled: '',
};

/**
 * A ghost button that deletes or disables gets a red `className`, which holds the red of both
 * themes. The dark text colour of the variant would win over it and make the button look like
 * any other, so the red is said again for the dark theme.
 */
function redInTheDark(className = ''): string | undefined {
    const names = className.split(/\s+/);
    if (names.includes('text-danger')) return 'dark:text-danger';
    if (names.includes('text-destructive')) return 'dark:text-destructive';
    return undefined;
}

/** Control heights aligned with the Input (h-8/h-9) and Select (h-8/h-9) primitives. */
const buttonSizes = {
    sm: 'h-8 px-3 text-xs in-data-dialog-footer:min-h-8',
    md: 'h-9 px-4 text-sm in-data-dialog-footer:min-h-9',
    lg: 'h-11 px-6 text-base in-data-dialog-footer:min-h-11',
    icon: 'p-2',
};

/** A label wider than its dialog takes a second line there. A label that fits keeps the button's height. */
const IN_DIALOG_FOOTER =
    'in-data-dialog-footer:h-auto in-data-dialog-footer:max-w-full in-data-dialog-footer:py-1 in-data-dialog-footer:whitespace-normal';

/** A link has no `disabled`: it stays visible, and neither a click nor the Tab key reaches it. */
const NOT_FOLLOWED = 'opacity-50 cursor-not-allowed pointer-events-none';

function stopFollowing(event: React.MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    (
        {
            className,
            variant = 'primary',
            size = 'md',
            fullWidth = false,
            asChild = false,
            href,
            loading = false,
            disabled,
            children,
            type,
            target,
            rel,
            ...props
        },
        ref,
    ) => {
        const classes =
            variant === 'unstyled'
                ? cn(className)
                : cn(
                      'inline-flex cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 dark:focus-visible:ring-white/20',
                      'disabled:opacity-50 disabled:cursor-not-allowed',
                      '[&_svg]:shrink-0',
                      IN_DIALOG_FOOTER,
                      buttonVariants[variant],
                      variant === 'ghost' && redInTheDark(className),
                      buttonSizes[size],
                      fullWidth && 'w-full',
                      className,
                  );
        const content = children as React.ReactNode;
        const spinner = loading ? (
            <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : null;

        // Security: prevent reverse tabnapping — automatically inject noopener/noreferrer when target="_blank"
        const safeRel =
            target === '_blank' ? [rel, 'noopener', 'noreferrer'].filter(Boolean).join(' ') : rel;

        if (href && !disabled) {
            return (
                <LinkComponent href={href} className={classes} target={target} rel={safeRel}>
                    {spinner}
                    {content}
                </LinkComponent>
            );
        }

        if (asChild) {
            const isBlocked = disabled || loading;
            const blockedProps = isBlocked
                ? { 'aria-disabled': true, tabIndex: -1, onClickCapture: stopFollowing }
                : {};
            return (
                <Slot.Root
                    ref={ref}
                    className={cn(classes, isBlocked && NOT_FOLLOWED)}
                    {...props}
                    {...blockedProps}
                >
                    {spinner}
                    <Slot.Slottable>{content}</Slot.Slottable>
                </Slot.Root>
            );
        }

        return (
            <button
                ref={ref}
                disabled={disabled || loading}
                className={classes}
                type={type || 'button'}
                {...props}
            >
                {spinner}
                {content}
            </button>
        );
    },
);

Button.displayName = 'Button';
