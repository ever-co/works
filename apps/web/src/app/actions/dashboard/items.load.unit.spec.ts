import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getItems, getCategoriesTags } = vi.hoisted(() => ({
    getItems: vi.fn(),
    getCategoriesTags: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'u-1' }) }));
vi.mock('@/lib/api', () => ({ workAPI: { getItems, getCategoriesTags } }));

import { loadItemsForList } from './items';

const items = [{ slug: 'pots', name: 'Pots' }];

describe('loadItemsForList', () => {
    beforeEach(() => {
        getItems.mockResolvedValue({ status: 'success', items });
        getCategoriesTags.mockResolvedValue({ categories: ['Garden'], tags: [], collections: [] });
    });

    it('answers the lists of a repository that could be read', async () => {
        await expect(loadItemsForList('w-1')).resolves.toEqual({
            items,
            categories: [{ id: 'Garden', name: 'Garden' }],
            tags: [],
            collections: [],
            itemsFailed: false,
            taxonomyFailed: false,
        });
    });

    it.each([
        ['a refused read', () => Promise.reject(new Error('no network'))],
        ['an unreadable repository', () => Promise.resolve({ items: [], unavailable: true })],
    ])('tells %s from an empty list', async (_case, read) => {
        getItems.mockImplementation(read);
        await expect(loadItemsForList('w-1')).resolves.toMatchObject({
            items: [],
            itemsFailed: true,
            taxonomyFailed: false,
        });

        getCategoriesTags.mockImplementation(read);
        await expect(loadItemsForList('w-1')).resolves.toMatchObject({ taxonomyFailed: true });
    });
});
