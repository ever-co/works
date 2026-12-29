'use client';

import { ChevronLeft, type LucideIcon } from 'lucide-react';

interface PaletteStepHeaderProps {
    icon: LucideIcon;
    title: string;
    backLabel: string;
    onBack: () => void;
}

/** The line above a step inside the palette: which command it belongs to, and the way back. */
export function PaletteStepHeader({
    icon: Icon,
    title,
    backLabel,
    onBack,
}: PaletteStepHeaderProps) {
    return (
        <div className="flex items-center gap-2 border-b border-border px-2 py-1.5 dark:border-border-dark">
            <button
                type="button"
                tabIndex={-1}
                aria-label={backLabel}
                onClick={onBack}
                data-testid="command-palette-back"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-text-muted hover:text-text md:h-7 md:w-7 dark:hover:text-text-dark"
            >
                <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </button>
            <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 truncate text-sm font-medium text-text dark:text-text-dark">
                {title}
            </span>
        </div>
    );
}
