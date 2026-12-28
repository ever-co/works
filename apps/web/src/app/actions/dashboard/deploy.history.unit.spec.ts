import { beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
        ) {
            super(message);
        }
    },
}));
vi.mock('./oauth', () => ({ checkGitProviderConnection: async () => ({ connected: true }) }));

import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';
import { deploy } from './deploy';

describe('deploy', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('reads the page again after a deployment that did not start, which is in its history', async () => {
        startDeployment.mockRejectedValue(new ApiResponseError('GitHub did not answer', 400));

        const result = await deploy('w1');

        expect(result).toMatchObject({ success: false, error: 'GitHub did not answer' });
        expect(revalidatePath).toHaveBeenCalledWith('/works/w1/deploy');
    });

    it.each([
        ['does not answer', new NoAnswerError('No answer', new TypeError('fetch failed'))],
        ['is down behind its gateway', new ApiResponseError('Bad gateway', 502)],
    ])('leaves the page as it is when the API %s', async (_, failure) => {
        startDeployment.mockRejectedValue(failure);

        const result = await deploy('w1');

        expect(result).toMatchObject({ success: false, error: failure.message });
        expect(revalidatePath).not.toHaveBeenCalled();
    });
});
