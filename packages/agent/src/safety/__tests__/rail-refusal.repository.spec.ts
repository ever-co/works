import { In, Not, type FindManyOptions, type Repository } from 'typeorm';
import type { RailRefusal } from '../../entities/rail-refusal.entity';
import { RailRefusalRepository } from '../rail-refusal.repository';

function makeRepository() {
    const find = jest.fn<Promise<RailRefusal[]>, [FindManyOptions<RailRefusal>]>();
    find.mockResolvedValue([]);
    const refusals = { find } as unknown as Repository<RailRefusal>;
    return { repository: new RailRefusalRepository(refusals), find };
}

describe('RailRefusalRepository.list', () => {
    it('leaves the collapsed days out of the page it reads', async () => {
        const { repository, find } = makeRepository();
        await repository.list({ userId: 'user-1', withoutCollapseKeys: ['storm', 'gale'] });

        expect(find.mock.calls[0][0].where).toEqual({
            userId: 'user-1',
            collapseKey: Not(In(['storm', 'gale'])),
        });
    });

    it('reads every row when no day is collapsed', async () => {
        const { repository, find } = makeRepository();
        await repository.list({ userId: 'user-1', withoutCollapseKeys: [] });

        expect(find.mock.calls[0][0].where).toEqual({ userId: 'user-1' });
    });
});
