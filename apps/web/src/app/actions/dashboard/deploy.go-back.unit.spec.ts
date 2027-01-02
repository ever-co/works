import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rollback, revalidatePath } = vi.hoisted(() => ({
    rollback: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/api', () => ({ workAPI: {}, websiteAPI: {}, deployAPI: { rollback } }));
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
            public readonly code?: string,
        ) {
            super(message);
        }
    },
}));
vi.mock('./oauth', () => ({ checkGitProviderConnection: vi.fn() }));

import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';
import { goBackToDeployment } from './deploy';

describe('goBackToDeployment', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([
        ['a reason it knows', 'deployment_in_progress', 'goBack.inProgress'],
        ['a reason it does not know', 'something_new', 'goBack.failed'],
    ])('says that nothing went back after a refusal with %s', async (_, code, text) => {
        rollback.mockRejectedValue(new ApiResponseError('Refused', 409, code));

        await expect(goBackToDeployment('w1', 'd1')).resolves.toEqual({
            success: false,
            error: text,
        });
        expect(revalidatePath).toHaveBeenCalledWith('/works/w1/deploy');
    });

    it.each([
        ['does not answer', new NoAnswerError('Look first', new TypeError('fetch failed'))],
        ['fails on the way', new ApiResponseError('Look first', 504)],
    ])('does not claim that nothing went back when the API %s', async (_, failure) => {
        rollback.mockRejectedValue(failure);

        await expect(goBackToDeployment('w1', 'd1')).resolves.toEqual({
            success: false,
            error: 'Look first',
        });
        expect(revalidatePath).not.toHaveBeenCalled();
    });
});
