import { describe, expect, it, vi } from 'vitest';

const { startDeployment, revalidatePath } = vi.hoisted(() => ({
    startDeployment: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/api', () => ({
    workAPI: { get: async () => ({ work: { gitProvider: 'github' } }) },
    deployAPI: { deploy: startDeployment },
    websiteAPI: {},
}));
vi.mock('./oauth', () => ({ checkGitProviderConnection: async () => ({ connected: true }) }));

import { deploy } from './deploy';

describe('deploy', () => {
    it('reads the page again after a deployment that did not start, which is in its history', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        startDeployment.mockRejectedValue(new Error('GitHub did not answer'));

        const result = await deploy('w1');

        expect(result).toMatchObject({ success: false, error: 'GitHub did not answer' });
        expect(revalidatePath).toHaveBeenCalledWith('/works/w1/deploy');
    });
});
