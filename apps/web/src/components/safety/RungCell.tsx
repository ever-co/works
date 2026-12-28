'use client';

import type { KeyboardEvent } from 'react';
import { Check, Lock } from 'lucide-react';
import type { ResolvedLadderEntry, TrustRung } from '@ever-works/contracts';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import type { RungCellState } from './ladder.shared';
import { useSafetyNames } from './use-safety-names';

export const RUNG_CELL_STYLE: Record<RungCellState, string> = {
    current: 'border-primary bg-primary/10 font-medium text-primary',
    starting: 'border-dashed border-primary/60 text-text dark:text-text-dark',
    available:
        'border-border text-text-muted dark:border-border-dark dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark',
    notOffered: 'border-transparent text-text-muted dark:text-text-muted-dark',
    aboveLimit:
        'border-transparent bg-surface-secondary text-text-muted dark:bg-surface-secondary-dark dark:text-text-muted-dark',
    narrowOnly:
        'border-dotted border-border text-text-muted dark:border-border-dark dark:text-text-muted-dark',
};

/** The sign of a state beside its colour: on the ladder and in the legend. */
export function RungMark({ state }: { state: RungCellState }) {
    if (state === 'current') return <Check className="h-3 w-3 shrink-0" aria-hidden />;
    if (state === 'aboveLimit') return <Lock className="h-3 w-3 shrink-0" aria-hidden />;
    return null;
}

const CLICKABLE = 'cursor-pointer';
const READ_ONLY = 'cursor-default';

export function RungCell({
    entry,
    rung,
    state,
    focusable,
    disabled,
    onChoose,
    onFocus,
    onKeyDown,
    buttonRef,
}: {
    entry: ResolvedLadderEntry;
    rung: TrustRung;
    state: RungCellState;
    /** The ladder is one stop of the Tab key: exactly one of its cells takes it. */
    focusable: boolean;
    disabled: boolean;
    onChoose: () => void;
    onFocus: () => void;
    onKeyDown: (event: KeyboardEvent) => void;
    buttonRef: (node: HTMLButtonElement | null) => void;
}) {
    const t = useTranslations('dashboard.settings.safety.ladder');
    const names = useSafetyNames();
    const isInForce = state === 'current' || state === 'starting';
    const isNotOffered = state === 'notOffered';
    const isInert = disabled || isNotOffered;

    const choose = () => {
        if (isInert) return;
        onChoose();
    };

    return (
        <div role="gridcell" aria-selected={isInForce}>
            <button
                ref={buttonRef}
                type="button"
                tabIndex={focusable ? 0 : -1}
                aria-disabled={isInert}
                aria-label={t('cellLabel', {
                    category: names.category(entry.category),
                    rung: names.rung(rung),
                    state: t(`states.${state}`),
                })}
                data-state={state}
                data-testid={`rung-${entry.category}-${rung}`}
                onClick={choose}
                onFocus={onFocus}
                onKeyDown={onKeyDown}
                className={cn(
                    'flex min-h-9 w-full items-center justify-center gap-1 rounded-md border px-1 py-1 text-center text-xs transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                    RUNG_CELL_STYLE[state],
                    isInert ? READ_ONLY : CLICKABLE,
                )}
            >
                <RungMark state={state} />
                <span
                    className={cn(
                        'min-w-0 break-words',
                        isNotOffered && 'line-through decoration-1',
                    )}
                >
                    {names.rung(rung)}
                </span>
            </button>
        </div>
    );
}
