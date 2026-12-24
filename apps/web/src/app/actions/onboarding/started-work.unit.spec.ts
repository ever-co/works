import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getAll } = vi.hoisted(() => ({ getAll: vi.fn() }));
vi.mock('@/lib/api/work', () => ({ workAPI: { getAll } }));

import { findStartedWorkAction } from './started-work';

const work = (slug: string) => ({ id: `id-${slug}`, slug, name: `Name of ${slug}`, extra: 1 });

describe('findStartedWorkAction', () => {
    beforeEach(() => getAll.mockReset());

    it('finds the Work by its exact address among similar ones', async () => {
        getAll.mockResolvedValue({
            works: [work('ai-robots-x12'), work('ai-robots-x1')],
            total: 2,
        });

        await expect(findStartedWorkAction('ai-robots-x1')).resolves.toEqual({
            id: 'id-ai-robots-x1',
            slug: 'ai-robots-x1',
            name: 'Name of ai-robots-x1',
        });
        expect(getAll).toHaveBeenCalledWith({ search: 'ai-robots-x1', limit: 5 });
    });

    it('answers null while there is no such Work', async () => {
        getAll.mockResolvedValue({ works: [work('ai-robots-x12')], total: 1 });

        await expect(findStartedWorkAction('ai-robots-x1')).resolves.toBeNull();
    });
});
