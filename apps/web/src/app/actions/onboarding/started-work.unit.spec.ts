import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getAll } = vi.hoisted(() => ({ getAll: vi.fn() }));
vi.mock('@/lib/api/work', () => ({ workAPI: { getAll } }));

import { findStartedWorkAction } from './started-work';

const other = { id: 'w-1', slug: 'other', name: 'Other', lastDeployCorrelationId: 'other-start' };
const mine = { id: 'w-2', slug: 'mine', name: 'Mine', lastDeployCorrelationId: 'my-start' };

describe('the Work of a start whose answer was lost', () => {
    beforeEach(() => {
        getAll.mockReset();
    });

    it('is the one this start has made, never another one', async () => {
        const generateStatus = { status: 'generating' };
        const works = [other, mine].map((work) => ({ ...work, generateStatus }));
        getAll.mockResolvedValue({ works });

        expect(await findStartedWorkAction('my-start')).toEqual({
            id: 'w-2',
            slug: 'mine',
            name: 'Mine',
        });
        expect(await findStartedWorkAction('no-such-start')).toBeNull();
    });

    it('is not there yet while its generation has not begun', async () => {
        getAll.mockResolvedValue({ works: [{ ...mine, generateStatus: null }] });

        expect(await findStartedWorkAction('my-start')).toBeNull();
    });

    it('counts as not found while the API does not answer', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        getAll.mockRejectedValue(new TypeError('fetch failed'));

        expect(await findStartedWorkAction('my-start')).toBeNull();
    });
});
