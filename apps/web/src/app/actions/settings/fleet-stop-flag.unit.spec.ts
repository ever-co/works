import { beforeEach, describe, expect, it, vi } from 'vitest';

const { serverFetch, page } = vi.hoisted(() => ({
    serverFetch: vi.fn(),
    page: { locale: 'pl' },
}));

vi.mock('@/lib/api/server-api', async () => {
    const actual =
        await vi.importActual<typeof import('@/lib/api/server-api')>('@/lib/api/server-api');
    return { ApiResponseError: actual.ApiResponseError, serverFetch, serverMutation: vi.fn() };
});
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'user-1' })) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: page.locale,
                messages: localeMessages(page.locale),
                namespace: namespace as 'api.errors',
            }),
    };
});

import { rawText } from '@/lib/__tests__/locale-messages';
import { ApiResponseError } from '@/lib/api/server-api';
import { getFleetKillSwitchAction } from './fleet';

/**
 * The Fleet header asks for the stop flag again as soon as it is shown, so a text of this action
 * replaces the one the page was opened with.
 */
describe('getFleetKillSwitchAction', () => {
    beforeEach(() => {
        serverFetch.mockReset();
    });

    it('says in the page language that the server did not answer', async () => {
        serverFetch.mockRejectedValue(new TypeError('fetch failed'));

        await expect(getFleetKillSwitchAction()).resolves.toEqual({
            success: false,
            data: null,
            error: rawText('pl', 'api.errors.noAnswer'),
        });
    });

    it('keeps the reason the API gives', async () => {
        serverFetch.mockRejectedValue(new ApiResponseError('Fleet is turned off.', 503));

        await expect(getFleetKillSwitchAction()).resolves.toMatchObject({
            success: false,
            error: 'Fleet is turned off.',
        });
    });
});
