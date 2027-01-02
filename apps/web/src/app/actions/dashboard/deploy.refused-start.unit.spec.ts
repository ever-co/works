import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), deploy: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/api', () => ({
    workAPI: { get: api.get },
    deployAPI: { deploy: api.deploy },
    websiteAPI: {},
}));
vi.mock('./oauth', () => ({ checkGitProviderConnection: async () => ({ connected: true }) }));

import { deploy } from './deploy';

function apiError(code: string | undefined, details: Record<string, unknown>): Error {
    return Object.assign(new Error('The text of the API'), { code, details });
}

describe('deploy: a start GitHub refused', () => {
    beforeEach(() => {
        api.get.mockResolvedValue({ work: { gitProvider: 'github' } });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([
        ['permission', 'startRefused.permission'],
        ['rate-limit', 'startRefused.rateLimit'],
        ['unavailable', 'startRefused.unavailable'],
        ['workflow-not-found', 'startRefused.workflowNotFound'],
        ['workflow-rejected', 'startRefused.workflowRejected'],
        ['start-file-not-added', 'startRefused.startFileNotAdded'],
    ])('says "%s" in the language of the page and offers another try', async (reason, text) => {
        api.deploy.mockRejectedValue(apiError('DEPLOY_START_REFUSED', { reason }));

        const result = await deploy('work-1');

        expect(result).toEqual({ success: false, data: null, error: text, canTryAgain: true });
    });

    it('offers no other try when the template has no start file for the provider', async () => {
        api.deploy.mockRejectedValue(
            apiError('DEPLOY_START_REFUSED', { reason: 'start-file-unknown' }),
        );

        await expect(deploy('work-1')).resolves.toMatchObject({
            error: 'startRefused.startFileUnknown',
            canTryAgain: false,
        });
    });

    it.each([
        ['a reason it does not know', 'DEPLOY_START_REFUSED', { reason: 'new-one' }],
        ['any other error', undefined, {}],
    ])('keeps the text of the API for %s', async (_name, code, details) => {
        api.deploy.mockRejectedValue(apiError(code, details));

        const result = await deploy('work-1');

        expect(result).toEqual({ success: false, data: null, error: 'The text of the API' });
    });
});
