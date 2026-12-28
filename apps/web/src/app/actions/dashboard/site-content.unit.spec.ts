import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveWorkSiteContentResponse, WorkSiteContent } from '@ever-works/contracts/api';

const { save, revalidatePath } = vi.hoisted(() => ({ save: vi.fn(), revalidatePath: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'u-1' }) }));
vi.mock('@/lib/api/site-content', () => ({ siteContentAPI: { save } }));

import { saveSiteContent } from './site-content';

const content: WorkSiteContent = {
    name: 'Harbor Coffee',
    tagline: '',
    description: '',
    author: 'Ben',
};
const request = { content, version: 'v1' };
const published: SaveWorkSiteContentResponse = {
    status: 'success',
    kind: 'landing-page',
    content,
    version: 'v2',
    changed: true,
    pullRequest: null,
};

describe('saveSiteContent', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('has the tab read again after a published save, so that Back shows the new copy', async () => {
        save.mockResolvedValue(published);

        await expect(saveSiteContent('w-1', request)).resolves.toMatchObject({ status: 'saved' });

        expect(revalidatePath).toHaveBeenCalledWith('/works/w-1/home-page');
    });

    it('leaves the tab alone when the change waits in a pull request', async () => {
        const pullRequest = { number: 7, url: 'https://git.example.com/pull/7', branch: 'copy' };
        save.mockResolvedValue({ ...published, pullRequest });

        await saveSiteContent('w-1', { ...request, createPullRequest: true });

        expect(revalidatePath).not.toHaveBeenCalled();
    });
});
