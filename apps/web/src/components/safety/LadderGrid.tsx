'use client';

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
    TRUST_RUNG_ORDER,
    type ResolvedLadder,
    type ResolvedLadderEntry,
    type TrustRung,
} from '@ever-works/contracts';
import { localeDirection } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { nextCell, RUNG_CELL_STATES, rungCellState, type RungCellState } from './ladder.shared';
import { RUNG_CELL_STYLE, RungCell, RungMark } from './RungCell';
import { useSafetyNames } from './use-safety-names';

/** Wide: name, four rungs, status in one line. Narrow: the same parts as a card. */
const ROW_LAYOUT =
    'grid grid-cols-2 items-center gap-2 @sm/ladder:grid-cols-4 @3xl/ladder:grid-cols-[minmax(0,1fr)_repeat(4,5.75rem)_10rem]';
const WHOLE_LINE_WHEN_NARROW = 'col-span-full @3xl/ladder:col-span-1';

/**
 * The trust ladder as a grid: a row for each kind of work, a cell for each rung. The workspace
 * and the agent screens draw it with their own status column and their own rules for a click.
 */
export function LadderGrid({
    ladder,
    label,
    disabled,
    busyCategory,
    states = RUNG_CELL_STATES,
    stateOf = rungCellState,
    onChoose,
    renderStatus,
    renderNote,
}: {
    ladder: ResolvedLadder;
    label: string;
    disabled: boolean;
    busyCategory: string | null;
    /** The states this ladder can show, in the order of its legend. */
    states?: readonly RungCellState[];
    stateOf?: (entry: ResolvedLadderEntry, rung: TrustRung) => RungCellState;
    onChoose: (entry: ResolvedLadderEntry, rung: TrustRung) => void;
    renderStatus: (entry: ResolvedLadderEntry) => ReactNode;
    /** What the last click on this row needs to be told, if anything. */
    renderNote: (entry: ResolvedLadderEntry) => ReactNode;
}) {
    const t = useTranslations('dashboard.settings.safety.ladder');
    const names = useSafetyNames();
    const direction = localeDirection(useLocale());
    const cells = useRef(new Map<string, HTMLButtonElement>());
    const [active, setActive] = useState({ row: 0, column: 0 });

    const size = { rows: ladder.entries.length, columns: TRUST_RUNG_ORDER.length };

    const moveFocus = (event: KeyboardEvent, from: { row: number; column: number }) => {
        const target = nextCell(event.key, from, size, direction);
        if (!target) return;
        event.preventDefault();
        setActive(target);
        cells.current.get(`${target.row}-${target.column}`)?.focus();
    };

    const keepCell = (key: string) => (node: HTMLButtonElement | null) => {
        if (node) {
            cells.current.set(key, node);
            return;
        }
        cells.current.delete(key);
    };

    return (
        <div className="@container/ladder">
            <div
                role="grid"
                aria-label={label}
                aria-readonly={disabled}
                className="divide-y divide-border rounded-lg border border-border dark:divide-border-dark dark:border-border-dark"
            >
                <div
                    role="row"
                    className={cn(
                        ROW_LAYOUT,
                        'sr-only px-4 py-2 text-xs text-text-muted dark:text-text-muted-dark @3xl/ladder:not-sr-only @3xl/ladder:grid @3xl/ladder:border-b @3xl/ladder:px-4 @3xl/ladder:py-2',
                    )}
                >
                    <span role="columnheader">{t('columnWork')}</span>
                    {TRUST_RUNG_ORDER.map((rung) => (
                        <span key={rung} role="columnheader" className="text-center">
                            {names.rung(rung)}
                        </span>
                    ))}
                    <span role="columnheader">{t('columnStatus')}</span>
                </div>
                {ladder.entries.map((entry, row) => (
                    <div
                        key={entry.category}
                        role="rowgroup"
                        className={cn('px-4 py-3', busyCategory === entry.category && 'opacity-60')}
                        aria-busy={busyCategory === entry.category}
                        data-testid={`ladder-row-${entry.category}`}
                    >
                        <div role="row" className={ROW_LAYOUT}>
                            <div role="rowheader" className={WHOLE_LINE_WHEN_NARROW}>
                                <p className="text-sm font-medium text-text dark:text-text-dark">
                                    {names.category(entry.category)}
                                </p>
                                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                    {names.categoryHelp(entry.category)}
                                </p>
                            </div>
                            {TRUST_RUNG_ORDER.map((rung, column) => (
                                <RungCell
                                    key={rung}
                                    entry={entry}
                                    rung={rung}
                                    state={stateOf(entry, rung)}
                                    disabled={disabled}
                                    focusable={active.row === row && active.column === column}
                                    onChoose={() => onChoose(entry, rung)}
                                    onFocus={() => setActive({ row, column })}
                                    onKeyDown={(event) => moveFocus(event, { row, column })}
                                    buttonRef={keepCell(`${row}-${column}`)}
                                />
                            ))}
                            <div role="gridcell" className={WHOLE_LINE_WHEN_NARROW}>
                                {renderStatus(entry)}
                            </div>
                        </div>
                        <LadderNoteRow>{renderNote(entry)}</LadderNoteRow>
                    </div>
                ))}
            </div>
            <LadderLegend states={states} />
        </div>
    );
}

function LadderNoteRow({ children }: { children: ReactNode }) {
    if (!children) return null;
    return (
        <div role="row" className="mt-2">
            <div role="gridcell">{children}</div>
        </div>
    );
}

function LadderLegend({ states }: { states: readonly RungCellState[] }) {
    const t = useTranslations('dashboard.settings.safety.ladder.states');
    return (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-text-muted dark:text-text-muted-dark">
            {states.map((state) => (
                <li key={state} className="flex items-center gap-1.5">
                    <LegendSwatch state={state} />
                    {t(state)}
                </li>
            ))}
        </ul>
    );
}

/** An empty outline this small needs a stronger line than the cell it stands for. */
const OUTLINE_ONLY: readonly RungCellState[] = ['available', 'narrowOnly'];

function LegendSwatch({ state }: { state: RungCellState }) {
    return (
        <span
            aria-hidden
            className={cn(
                'inline-flex h-4 w-6 shrink-0 items-center justify-center rounded-sm border',
                RUNG_CELL_STYLE[state],
                OUTLINE_ONLY.includes(state) && 'border-border-secondary dark:border-white/30',
            )}
        >
            <RungMark state={state} />
            {state === 'notOffered' && <span className="h-px w-4 bg-current" />}
        </span>
    );
}
