import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getWorks: vi.fn(), getWork: vi.fn() }));
vi.mock('../../../services/api.service', () => ({ getApiService: () => api }));

import { filterWorks, WorkPromptService } from '../work-prompt.service';
import { findWork, loadAllWorks, resolveWorkId } from '../works';

const ID = '11111111-1111-4111-8111-111111111111';
const works = Array.from({ length: 130 }, (_, index) => ({
    id: `work-${index + 1}`,
    slug: `site-${index + 1}`,
    name: `Garden ${index + 1}`,
    owner: 'anna',
}));

describe('the Works a command can name', () => {
    beforeEach(() => {
        api.getWork.mockReset();
        api.getWorks.mockReset();
        api.getWorks.mockImplementation(async ({ limit, offset, search }) => {
            const found = works.filter((work) => !search || work.slug.includes(search));
            return { works: found.slice(offset, offset + limit), total: found.length };
        });
    });

    it('are all loaded, page after page', async () => {
        const all = await loadAllWorks();

        expect(all).toHaveLength(130);
        expect(api.getWorks).toHaveBeenCalledTimes(2);
    });

    it('are found by the whole short name, not by a part of it', async () => {
        const work = await findWork('Site-1');

        expect(work.id).toBe('work-1');
        await expect(findWork('site')).rejects.toMatchObject({ code: 'not_found' });
    });

    it('need the id when two of them have the same short name', async () => {
        const twins = [
            { ...works[0], id: 'mine' },
            { ...works[0], id: 'shared', owner: 'marie' },
        ];
        api.getWorks.mockResolvedValue({ works: twins, total: 2 });

        const refusal = expect(findWork('site-1')).rejects;
        await refusal.toMatchObject({ code: 'invalid', details: { ids: ['mine', 'shared'] } });
    });

    it('are read by their id without a search', async () => {
        api.getWork.mockResolvedValue({ work: { ...works[0], id: ID } });

        await expect(findWork(ID)).resolves.toMatchObject({ id: ID });
        await expect(resolveWorkId(ID)).resolves.toBe(ID);
        expect(api.getWork).toHaveBeenCalledTimes(1);
        expect(api.getWorks).not.toHaveBeenCalled();
    });

    it('stop the command when they cannot be loaded', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        api.getWorks.mockRejectedValue(new Error('The API is down'));

        const pick = new WorkPromptService().promptWorkSelection();

        await expect(pick).rejects.toThrow('The API is down');
    });

    it('are narrowed in the menu by name or short name', () => {
        const listed = works as unknown as Parameters<typeof filterWorks>[0];

        expect([...filterWorks(listed, 'garden 130')]).toEqual(['work-130']);
        expect([...filterWorks(listed, 'SITE-129')]).toEqual(['work-129']);
        expect(filterWorks(listed, undefined).size).toBe(130);
    });
});
