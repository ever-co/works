import { describe, expect, it } from 'vitest';
import type { ResolvedLadderEntry } from '@ever-works/contracts';
import {
    canGoBackToStart,
    isNotEnforcedYet,
    isTypedName,
    nextCell,
    rungCellState,
    workspaceChoice,
} from './ladder.shared';

function entry(changes: Partial<ResolvedLadderEntry> = {}): ResolvedLadderEntry {
    return {
        category: 'publish.external',
        rung: 'draft',
        decidedBy: 'workspace',
        ceiling: 'ask',
        draftable: true,
        defaultRung: 'ask',
        workspaceRung: null,
        grantId: 'grant-1',
        enforced: true,
        ...changes,
    };
}

const money = entry({
    category: 'spend.commitment',
    rung: 'off',
    ceiling: 'off',
    draftable: false,
    defaultRung: 'off',
    decidedBy: 'default',
    grantId: null,
    enforced: false,
});

describe('what a rung says about itself', () => {
    it('tells an enforced rung from a starting setting nobody is held to yet', () => {
        const starting = entry({ rung: 'ask', decidedBy: 'default', enforced: false });

        expect(rungCellState(entry(), 'draft')).toBe('current');
        expect(rungCellState(starting, 'ask')).toBe('starting');
        expect(isNotEnforcedYet(entry({ rung: 'auto', enforced: false }))).toBe(false);
        expect(isNotEnforcedYet(money)).toBe(false);
    });

    it('marks what is above the limit and what is not offered', () => {
        expect(rungCellState(entry(), 'auto')).toBe('aboveLimit');
        expect(rungCellState(entry({ draftable: false, rung: 'off' }), 'draft')).toBe('notOffered');
    });
});

describe('what choosing a rung leads to', () => {
    it('goes down at once and up only one rung', () => {
        const wide = entry({ ceiling: 'auto' });

        expect(workspaceChoice(wide, 'off')).toEqual({ kind: 'set', rung: 'off' });
        expect(workspaceChoice(wide, 'ask')).toEqual({ kind: 'promote', rung: 'ask' });
        expect(workspaceChoice(wide, 'auto')).toEqual({
            kind: 'skip',
            first: 'ask',
            wanted: 'auto',
        });
    });

    it('never offers a way past a limit or towards money', () => {
        expect(workspaceChoice(entry(), 'auto')).toEqual({ kind: 'ceiling' });
        expect(workspaceChoice(money, 'draft')).toEqual({ kind: 'money' });
        expect(workspaceChoice(money, 'auto')).toEqual({ kind: 'money' });
    });

    it('enforces the starting setting when its own rung is chosen', () => {
        const starting = entry({ rung: 'ask', decidedBy: 'default', enforced: false });
        expect(workspaceChoice(starting, 'ask')).toEqual({ kind: 'set', rung: 'ask' });
    });
});

describe('going back to the starting setting', () => {
    it('is no way around the one-rung-at-a-time rule', () => {
        expect(canGoBackToStart(entry({ rung: 'off', defaultRung: 'ask' }))).toBe(false);
        expect(canGoBackToStart(entry({ rung: 'ask', defaultRung: 'ask' }))).toBe(true);
        expect(canGoBackToStart(entry({ rung: 'ask', decidedBy: 'default' }))).toBe(false);
    });
});

describe('small rules of the grid', () => {
    it('moves with the arrows in the reading direction and stops at the edges', () => {
        const size = { rows: 3, columns: 4 };
        const start = { row: 1, column: 0 };

        expect(nextCell('ArrowRight', start, size, 'ltr')).toEqual({ row: 1, column: 1 });
        expect(nextCell('ArrowLeft', start, size, 'rtl')).toEqual({ row: 1, column: 1 });
        expect(nextCell('ArrowLeft', start, size, 'ltr')).toEqual(start);
        expect(nextCell('End', start, size, 'ltr')).toEqual({ row: 2, column: 0 });
        expect(nextCell('a', start, size, 'ltr')).toBeNull();
    });

    it('takes the typed name whatever its capitals, and nothing shorter', () => {
        expect(isTypedName(' browse THE web ', 'Browse the web')).toBe(true);
        expect(isTypedName('Browse', 'Browse the web')).toBe(false);
    });
});
