import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rawText } from '@/lib/__tests__/locale-messages';

vi.mock('next/headers', () => ({
    headers: async () => new Headers({ [BROWSER_WORKSPACE_SCOPE_HEADER]: 'personal' }),
}));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: 'de',
                messages: localeMessages('de'),
                namespace: namespace as 'api.errors',
            }),
    };
});
vi.mock('../feature-flags/demo', () => ({ getDemoConfig: vi.fn() }));
vi.mock('../auth/cookies', () => ({ getAuthAccessCookie: async () => 'access-token' }));
vi.mock('../constants', () => ({
    ALLOWED_REDIRECT_URLS: ['app.example'],
    API_URL: 'https://api.example',
    LOCALES: ['en', 'de'],
    ROUTES: { DASHBOARD: '/' },
    WEB_URL: 'https://app.example',
}));

import { BROWSER_WORKSPACE_SCOPE_HEADER } from '../workspace-scope';
import { serverFetch } from './server-api';

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', fetchMock);
});

function answerWith(status: number, message: string, error: string) {
    const body = { statusCode: status, message, error };
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe('serverFetch when the Git provider cannot be used', () => {
    it('says in the page language where to turn the provider on', async () => {
        answerWith(404, 'Git provider not found: github', 'GitProviderNotFoundError');

        await expect(serverFetch('/works')).rejects.toMatchObject({
            message: rawText('de', 'dashboard.gitProvider.errors.notAvailable'),
            statusCode: 404,
            details: { message: 'Git provider not found: github' },
        });
    });

    it('says in the page language that there is none', async () => {
        answerWith(409, 'No Git provider configured or available', 'NoGitProviderError');

        await expect(serverFetch('/works')).rejects.toMatchObject({
            message: rawText('de', 'dashboard.gitProvider.selector.noProviders'),
            statusCode: 409,
        });
    });

    it.each(['NotFoundException', 'Not Found', 'constructor'])(
        'keeps the reason of any other error (%s)',
        async (name) => {
            answerWith(404, 'Work not found', name);

            await expect(serverFetch('/works')).rejects.toMatchObject({
                message: 'Work not found',
            });
        },
    );
});
