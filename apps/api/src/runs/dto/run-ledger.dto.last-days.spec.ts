import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListRunsQueryDto, toRunLedgerFilters } from './run-ledger.dto';

/** `GET /api/runs?windowDays=30&tool=search.query`: what a row of the spending table opens. */
describe('ListRunsQueryDto: windowDays and tool', () => {
    async function read(params: Record<string, string>) {
        const query = plainToInstance(ListRunsQueryDto, params);
        const errors = await validate(query);
        return { query, refused: errors.map((error) => error.property) };
    }

    it.each(['7', '30', '90'])('reads the last %s days', async (windowDays) => {
        const { query, refused } = await read({ windowDays });

        expect(refused).toEqual([]);
        expect(query.windowDays).toBe(Number(windowDays));
    });

    it.each(['0', '31', '365', 'all'])('refuses the last %s days', async (windowDays) => {
        const { refused } = await read({ windowDays });

        expect(refused).toEqual(['windowDays']);
    });

    it('filters by the kind of call, and by none when it is left out', async () => {
        const chosen = await read({ tool: 'search.query' });
        const none = await read({});

        expect(chosen.refused).toEqual([]);
        expect(toRunLedgerFilters(chosen.query).tool).toBe('search.query');
        expect(toRunLedgerFilters(none.query).tool).toBeUndefined();
    });

    it('refuses a kind of call longer than any price-list key', async () => {
        const { refused } = await read({ tool: 'x'.repeat(65) });

        expect(refused).toEqual(['tool']);
    });
});
