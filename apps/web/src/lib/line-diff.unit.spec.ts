import { describe, expect, it } from 'vitest';
import { diffLines, foldUnchangedLines } from './line-diff';

function signed(before: string, after: string): string[] {
    const signs = { same: ' ', removed: '-', added: '+' };
    return diffLines(before, after).map((line) => `${signs[line.change]}${line.text}`);
}

describe('diffLines', () => {
    it('shows what a changed line said and what it says now', () => {
        const before = 'Be kind.\nAnswer in English.\nAsk first.';
        const after = 'Be kind.\nAnswer in German.\nAsk first.';

        expect(signed(before, after)).toEqual([
            ' Be kind.',
            '-Answer in English.',
            '+Answer in German.',
            ' Ask first.',
        ]);
    });

    it('keeps the lines around an added and a removed one as unchanged', () => {
        expect(signed('one\ntwo\nthree', 'zero\none\nthree')).toEqual([
            '+zero',
            ' one',
            '-two',
            ' three',
        ]);
    });
});

describe('foldUnchangedLines', () => {
    it('folds a long unchanged part and keeps every changed line', () => {
        const lines = Array.from({ length: 40 }, (_, index) => `line ${index}`);
        const changed = [...lines];
        changed[39] = 'the last line';

        const rows = foldUnchangedLines(diffLines(lines.join('\n'), changed.join('\n')));

        expect(rows.length).toBeLessThan(12);
        expect(JSON.stringify(rows)).toContain('the last line');
        expect(JSON.stringify(rows)).toContain('line 39');
    });
});
