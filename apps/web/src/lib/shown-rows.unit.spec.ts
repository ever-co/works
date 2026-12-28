import { describe, expect, it, vi } from 'vitest';
import { nextShownRows, parseShownRows, readShownRows } from './shown-rows';

interface Row {
    id: string;
}

function listOf(count: number) {
    const all: Row[] = Array.from({ length: count }, (_, index) => ({ id: `r${index}` }));
    return vi.fn(async ({ limit, offset = 0 }: { limit: number; offset?: number }) => ({
        data: all.slice(offset, offset + limit),
        meta: { total: count },
    }));
}

describe('parseShownRows', () => {
    it.each([
        [undefined, 100],
        [null, 100],
        ['', 100],
        ['lots', 100],
        ['-300', 100],
        ['200', 200],
        ['250', 300],
        [['300', '100'], 300],
        ['99999999', 5000],
    ])('reads %s as %i rows', (param, expected) => {
        expect(parseShownRows(param, 100)).toBe(expected);
    });
});

describe('nextShownRows', () => {
    it('adds one step to what the address asks for', () => {
        expect(nextShownRows(null, 100)).toBe(200);
        expect(nextShownRows('200', 100)).toBe(300);
    });

    it('stops where a page can hold no more', () => {
        expect(nextShownRows('5000', 100)).toBeNull();
    });
});

describe('readShownRows', () => {
    it('reads one page when one is enough', async () => {
        const readPage = listOf(240);
        const { rows, total } = await readShownRows(100, readPage);
        expect(rows).toHaveLength(100);
        expect(total).toBe(240);
        expect(readPage.mock.calls).toEqual([[{ limit: 100 }]]);
    });

    it('goes on in further pages past the most rows of one read', async () => {
        const readPage = listOf(460);
        const { rows } = await readShownRows(500, readPage);
        expect(rows).toHaveLength(460);
        expect(rows.at(-1)).toEqual({ id: 'r459' });
        expect(readPage.mock.calls).toEqual([
            [{ limit: 200 }],
            [{ limit: 200, offset: 200 }],
            [{ limit: 60, offset: 400 }],
        ]);
    });

    it('shows a row once when it moved between two reads', async () => {
        const readPage = vi
            .fn()
            .mockResolvedValueOnce({ data: [{ id: 'a' }, { id: 'b' }], meta: { total: 201 } })
            .mockResolvedValueOnce({ data: [{ id: 'b' }], meta: { total: 201 } });
        const { rows } = await readShownRows(300, readPage);
        expect(rows).toEqual([{ id: 'a' }, { id: 'b' }]);
    });
});
