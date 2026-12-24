import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getAuthFromCookie } = vi.hoisted(() => ({ getAuthFromCookie: vi.fn() }));

vi.mock('@/lib/auth', () => ({ getAuthFromCookie }));

import { redirect } from 'next/navigation';
import { serverAnswersAction } from './server-answers';

describe('serverAnswersAction', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('is true for a person who is signed in', async () => {
        getAuthFromCookie.mockResolvedValue({ id: 'user-1' });

        await expect(serverAnswersAction()).resolves.toBe(true);
    });

    it('is true when the session has ended, so that the page can lead to the sign-in page', async () => {
        getAuthFromCookie.mockResolvedValue(null);

        await expect(serverAnswersAction()).resolves.toBe(true);
    });

    it('is false when the API does not answer', async () => {
        getAuthFromCookie.mockRejectedValue(new Error('no answer'));

        await expect(serverAnswersAction()).resolves.toBe(false);
    });

    it('lets a redirect through', async () => {
        getAuthFromCookie.mockImplementation(async () => redirect('/login?demo=expired'));

        await expect(serverAnswersAction()).rejects.toThrow('NEXT_REDIRECT');
    });
});
