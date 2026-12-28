import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ bulkDeleteItems: vi.fn(), bulkFeatureItems: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'u-1' })) }));
vi.mock('@/lib/api', () => ({ itemsGeneratorAPI: api, screenshotAPI: {}, workAPI: {} }));

import { changeItemsTogether } from './items';

describe('the action that changes several items', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        api.bulkDeleteItems.mockReset();
        api.bulkFeatureItems.mockReset();
    });

    it('answers the items the API could not change', async () => {
        const errors = [{ item_slug: 'tea-tin', message: 'Not found' }];
        api.bulkDeleteItems.mockResolvedValue({ requested: 2, succeeded: 1, failed: 1, errors });

        const answer = await changeItemsTogether('w-1', 'delete', ['teapot', 'tea-tin']);
        expect(answer).toEqual({ failures: errors });
    });

    it('says that the whole call was refused, so the run can stop', async () => {
        api.bulkFeatureItems.mockRejectedValue(new Error('The server does not answer'));

        const answer = await changeItemsTogether('w-1', 'feature', ['teapot']);
        expect(answer).toEqual({ failures: [], refusal: 'The server does not answer' });
    });
});
