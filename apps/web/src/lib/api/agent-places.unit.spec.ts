import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getAll: vi.fn() }));

vi.mock('./missions', () => ({ missionsAPI: { list: vi.fn() } }));
vi.mock('./work', () => ({ workAPI: { getAll: mocks.getAll } }));
vi.mock('./work-proposals', () => ({ workProposalsAPI: { list: vi.fn() } }));

import { readAgentPlaces } from './agent-places';

const ALL_WORKS = Array.from({ length: 150 }, (_, index) => ({
    id: `work-${index}`,
    name: `Work ${index}`,
    slug: `work-${index}`,
    userRole: 'owner',
}));

describe('the Works an Agent can be put in', () => {
    beforeEach(() => {
        mocks.getAll.mockReset();
        mocks.getAll.mockImplementation(async ({ limit }: { limit: number }) => ({
            works: ALL_WORKS.slice(0, limit),
        }));
    });

    it('offers every Work of a person who has more than a hundred', async () => {
        const places = await readAgentPlaces('work');

        expect(places).toHaveLength(150);
        expect(places.at(-1)).toEqual({ id: 'work-149', label: 'Work 149' });
    });

    it('leaves out a Work that somebody else owns', async () => {
        const shared = { id: 'shared', name: 'Shared', slug: 'shared', userRole: 'viewer' };
        mocks.getAll.mockResolvedValue({ works: [ALL_WORKS[0], shared] });

        expect(await readAgentPlaces('work')).toEqual([{ id: 'work-0', label: 'Work 0' }]);
    });
});
