import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListRunsQueryDto, toRunLedgerFilters } from './run-ledger.dto';

/** `GET /api/runs?failureCode=...`: only the runs that failed for these reasons. */
describe('ListRunsQueryDto: failureCode', () => {
    it.each([
        ['timeout', ['timeout']],
        [
            ['timeout', 'budget-stop'],
            ['timeout', 'budget-stop'],
        ],
        ['timeout,unknown', ['timeout', 'unknown']],
    ])('reads %p', async (failureCode, expected) => {
        const query = plainToInstance(ListRunsQueryDto, { failureCode });

        await expect(validate(query)).resolves.toEqual([]);
        expect(toRunLedgerFilters(query).failureCodes).toEqual(expected);
    });

    it('filters nothing when it is left out', () => {
        const query = plainToInstance(ListRunsQueryDto, {});

        expect(toRunLedgerFilters(query).failureCodes).toBeUndefined();
    });

    it('refuses a reason that does not exist', async () => {
        const query = plainToInstance(ListRunsQueryDto, { failureCode: 'bad-luck' });

        const errors = await validate(query);

        expect(errors.map((error) => error.property)).toEqual(['failureCode']);
    });
});
