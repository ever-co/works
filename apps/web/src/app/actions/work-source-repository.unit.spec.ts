import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
            public readonly code?: string,
            public readonly details?: Record<string, unknown>,
        ) {
            super(message);
        }
    }
    return {
        ApiResponseError,
        getAuthFromCookie: vi.fn(),
        refreshSourceRepository: vi.fn(),
        revalidatePath: vi.fn(),
    };
});

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@/lib/api', () => ({
    workAPI: { refreshSourceRepository: mocks.refreshSourceRepository },
}));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: mocks.ApiResponseError }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: mocks.getAuthFromCookie }));
vi.mock('@/lib/auth/signed-out-message', () => ({ signedOutMessage: async () => 'Sign in' }));

import { checkRepositoryName } from './work-source-repository';

describe('checkRepositoryName', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getAuthFromCookie.mockResolvedValue({ id: 'user-1' });
    });

    it('asks nothing for a person who is signed out', async () => {
        mocks.getAuthFromCookie.mockResolvedValue(null);

        expect(await checkRepositoryName('w-1')).toEqual({ outcome: 'failed', message: 'Sign in' });
        expect(mocks.refreshSourceRepository).not.toHaveBeenCalled();
    });

    it('shows the Work under its new repository after a move', async () => {
        mocks.refreshSourceRepository.mockResolvedValue({
            status: 'success',
            outcome: 'updated',
            changed: true,
            previous: 'acme/recipes',
            current: 'acme-kitchen/recipes',
        });

        expect(await checkRepositoryName('w-1')).toEqual({
            outcome: 'moved',
            previous: 'acme/recipes',
            current: 'acme-kitchen/recipes',
        });
        expect(mocks.revalidatePath).toHaveBeenCalledWith('/works/w-1', 'layout');
    });

    it('passes on the known reason of a refusal', async () => {
        mocks.refreshSourceRepository.mockRejectedValue(
            new mocks.ApiResponseError('not moved', 409, undefined, {
                outcome: 'refused',
                reason: 'repository-id-mismatch',
                previous: 'acme/recipes',
            }),
        );

        expect(await checkRepositoryName('w-1')).toEqual({
            outcome: 'refused',
            refusal: 'repositoryIdMismatch',
            previous: 'acme/recipes',
        });
    });

    it.each([
        [403, { outcome: 'notAllowed' }],
        [429, { outcome: 'failed', message: 'Too many' }],
        [503, { outcome: 'failed' }],
    ])(
        'answers a %i with a result the page has its own words for',
        async (statusCode, expected) => {
            mocks.refreshSourceRepository.mockRejectedValue(
                new mocks.ApiResponseError('Too many', statusCode),
            );

            expect(await checkRepositoryName('w-1')).toEqual(expected);
        },
    );
});
