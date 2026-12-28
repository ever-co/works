import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/lib/api/server-api';
import { leaveWork } from './members';

const leave = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api', () => ({ membersAPI: { leave } }));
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
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'tom' }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next-intl/server', () => ({
    getTranslations: async (area: string) => (key: string) => `${area}.${key}`,
}));

const TEXTS = 'dashboard.workDetail.leave';

describe('leaveWork', () => {
    // In braces: a hook that returns a function has it called after each test.
    beforeEach(() => {
        leave.mockReset();
    });

    it('takes the person off the Work', async () => {
        leave.mockResolvedValue({ status: 'success' });

        expect(await leaveWork('w1')).toEqual({ status: 'success' });
        expect(leave).toHaveBeenCalledWith('w1');
    });

    it.each([
        [400, 'errors.owner'],
        [403, 'errors.notMember'],
        [404, 'errors.notMember'],
        [500, 'errors.failed'],
    ])("answers a %i with the page's own text", async (statusCode, key) => {
        leave.mockRejectedValue(new ApiResponseError('English text of the API', statusCode));

        expect(await leaveWork('w1')).toEqual({ status: 'error', message: `${TEXTS}.${key}` });
    });

    it('says to try again when the API did not answer', async () => {
        leave.mockRejectedValue(new Error('fetch failed'));

        expect(await leaveWork('w1')).toEqual({
            status: 'error',
            message: `${TEXTS}.errors.failed`,
        });
    });
});
