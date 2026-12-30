import {
    compareRung,
    nextRungUp,
    offeredRungs,
    type LadderedActionCategory,
    type ReadinessDto,
    type ResolvedLadder,
    type ResolvedLadderEntry,
    type TrustRung,
} from '@ever-works/contracts';

/** What one cell of the trust ladder says about its rung. */
export type RungCellState =
    'current' | 'starting' | 'available' | 'notOffered' | 'aboveLimit' | 'narrowOnly';

/** The states of the workspace ladder, in the order of its legend. */
export const RUNG_CELL_STATES: readonly RungCellState[] = [
    'current',
    'starting',
    'available',
    'notOffered',
    'aboveLimit',
];

/** What choosing one rung on the workspace ladder leads to. */
export type RungChoice =
    | { kind: 'none' }
    | { kind: 'set'; rung: TrustRung }
    | { kind: 'promote'; rung: TrustRung }
    | { kind: 'skip'; first: TrustRung; wanted: TrustRung }
    | { kind: 'ceiling' }
    | { kind: 'money' };

/** Agents never spend real money: the one kind of work whose limit is the bottom rung. */
export function isNeverAvailable(entry: ResolvedLadderEntry): boolean {
    return entry.ceiling === 'off';
}

/**
 * True when the rung shown is a starting setting the platform does not hold agents to yet. On
 * Auto there is nothing to hold, and money has no way to happen, so neither is waiting.
 */
export function isNotEnforcedYet(entry: ResolvedLadderEntry): boolean {
    if (entry.enforced) return false;
    if (entry.rung === 'auto') return false;
    return !isNeverAvailable(entry);
}

export function rungCellState(entry: ResolvedLadderEntry, rung: TrustRung): RungCellState {
    if (compareRung(rung, entry.ceiling) > 0) return 'aboveLimit';
    if (!offeredRungs(entry.draftable).includes(rung)) return 'notOffered';
    if (rung !== entry.rung) return 'available';
    return isNotEnforcedYet(entry) ? 'starting' : 'current';
}

export function workspaceChoice(entry: ResolvedLadderEntry, rung: TrustRung): RungChoice {
    const state = rungCellState(entry, rung);
    if (state === 'aboveLimit') {
        return isNeverAvailable(entry) ? { kind: 'money' } : { kind: 'ceiling' };
    }
    if (state === 'notOffered') return { kind: 'none' };
    if (state === 'current') return { kind: 'none' };
    if (compareRung(rung, entry.rung) <= 0) return { kind: 'set', rung };

    const next = nextRungUp(entry.rung, entry.draftable);
    if (next === null) return { kind: 'none' };
    if (next === rung) return { kind: 'promote', rung };
    return { kind: 'skip', first: next, wanted: rung };
}

/**
 * Taking a workspace rung away brings the starting setting back, which nothing enforces yet. That
 * may never be a way past the one-rung-at-a-time rule, so it is offered only when the starting
 * setting is the same rung or a stricter one.
 */
export function canGoBackToStart(entry: ResolvedLadderEntry): boolean {
    if (entry.decidedBy !== 'workspace') return false;
    if (entry.grantId === null) return false;
    if (isNeverAvailable(entry)) return false;
    if (entry.rung === 'auto') return false;
    return compareRung(entry.defaultRung, entry.rung) <= 0;
}

/** False once the rung of this row was taken back, here or somewhere else. */
export function isStillGranted(ladder: ResolvedLadder, entry: ResolvedLadderEntry): boolean {
    return ladder.entries.some((row) => row.grantId === entry.grantId);
}

export function readinessOf(
    readiness: readonly ReadinessDto[] | null,
    category: LadderedActionCategory,
): ReadinessDto | null {
    return readiness?.find((row) => row.category === category) ?? null;
}

/** A typed name confirms when it is the shown one, whatever the capitals and the outer spaces. */
export function isTypedName(typed: string, name: string): boolean {
    return typed.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase();
}

/** The cell the arrow, Home and End keys lead to, or null for every other key. */
export function nextCell(
    key: string,
    from: { row: number; column: number },
    size: { rows: number; columns: number },
    direction: 'ltr' | 'rtl',
): { row: number; column: number } | null {
    const forward = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const lastRow = size.rows - 1;
    const lastColumn = size.columns - 1;

    if (key === forward) return { ...from, column: Math.min(from.column + 1, lastColumn) };
    if (key === backward) return { ...from, column: Math.max(from.column - 1, 0) };
    if (key === 'ArrowDown') return { ...from, row: Math.min(from.row + 1, lastRow) };
    if (key === 'ArrowUp') return { ...from, row: Math.max(from.row - 1, 0) };
    if (key === 'Home') return { ...from, row: 0 };
    if (key === 'End') return { ...from, row: lastRow };
    return null;
}
