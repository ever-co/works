'use client';

import { Command } from 'cmdk';
import { ArrowRight, PanelLeft } from 'lucide-react';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { directionOfText } from '@/lib/utils/bidi';
import { cn } from '@/lib/utils/cn';
import type { PaletteRow as PaletteRowModel } from './registry/sections';

/** These show a side: "go on", and the side menu at the start of the page. */
const ICONS_WITH_A_SIDE = new Set([ArrowRight, PanelLeft]);

interface PaletteRowProps {
    row: PaletteRowModel;
    onActivate: (row: PaletteRowModel) => void;
    /** A click on a row that cannot be chosen: the reason is read out. */
    onBlocked?: (reason: string) => void;
}

/**
 * One palette row: icon · title · optional secondary line · optional status
 * badge. Status is always a text badge, never colour alone. Rows are at least
 * 44 px tall on small screens so they stay comfortable touch targets. A row that
 * cannot be chosen says why at its end, in place of the status, and the list
 * primitive keeps it out of the keys and the clicks.
 */
export function PaletteRow({ row, onActivate, onBlocked }: PaletteRowProps) {
    const dateTimeText = useDateTimeText();
    const start = row.startsAt ? dateTimeText(row.startsAt) : null;
    const subtitle = [row.subtitle, start].filter(Boolean).join(' · ');
    const Icon = row.icon;
    const hasASide = ICONS_WITH_A_SIDE.has(row.icon);
    const isDisabled = Boolean(row.disabledReason);
    // The list primitive drops the click handler of a disabled row, but not this one.
    const onClickCapture = () => {
        if (row.disabledReason) onBlocked?.(row.disabledReason);
    };
    return (
        <Command.Item
            value={row.key}
            disabled={isDisabled}
            onSelect={() => onActivate(row)}
            onClickCapture={onClickCapture}
            data-testid="command-palette-row"
            data-row-key={row.key}
            data-action={row.action.type}
            className={cn(
                'flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm md:min-h-9',
                'text-text dark:text-text-dark',
                'outline-offset-[-2px] aria-selected:bg-primary/10 aria-selected:outline aria-selected:outline-2 aria-selected:outline-primary',
                'data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50',
            )}
        >
            <Icon
                className={cn(
                    'h-4 w-4 shrink-0 text-text-muted dark:text-text-muted-dark',
                    hasASide && 'rtl:rotate-180',
                )}
                aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
                <span dir={directionOfText(row.name ?? row.title)} className="block truncate">
                    {row.title}
                </span>
                {subtitle ? (
                    <span
                        dir={directionOfText(subtitle)}
                        className="block truncate text-xs text-text-muted dark:text-text-muted-dark"
                    >
                        {subtitle}
                    </span>
                ) : null}
            </span>
            {row.disabledReason ? (
                <span
                    data-testid="command-palette-row-reason"
                    className="max-w-[45%] shrink-0 text-end text-xs"
                >
                    {row.disabledReason}
                </span>
            ) : null}
            {row.badge && !isDisabled ? (
                <span
                    data-testid="command-palette-row-badge"
                    className={cn(
                        'shrink-0 rounded-full border px-2 py-0.5 text-[11px] leading-none',
                        'border-border dark:border-border-dark',
                        'text-text-secondary dark:text-text-secondary-dark',
                    )}
                >
                    {row.badge}
                </span>
            ) : null}
        </Command.Item>
    );
}
