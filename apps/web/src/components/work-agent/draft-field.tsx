import type { ComponentProps, ReactNode } from 'react';

interface DraftFieldProps {
    label: string;
    field: ComponentProps<'input'>;
    onLeave: () => void;
    /** The question about an unclear number. */
    children?: ReactNode;
}

/** A field of the Work Agent settings for a number the way the page writes it. */
export function DraftField({ label, field, onLeave, children }: DraftFieldProps) {
    return (
        <div className="space-y-2">
            <label className="block space-y-1.5">
                <span className="text-xs text-text-muted dark:text-text-muted-dark">{label}</span>
                <input
                    {...field}
                    onBlur={onLeave}
                    className="w-full h-9 rounded-lg border border-border dark:border-border-dark bg-background dark:bg-background-dark px-3 text-sm text-text dark:text-text-dark outline-none focus:ring-2 focus:ring-primary/25 rtl:text-right"
                />
            </label>
            {children}
        </div>
    );
}
