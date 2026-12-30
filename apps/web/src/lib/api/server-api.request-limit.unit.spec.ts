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

function refuseWith(body: Record<string, unknown>) {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status: 429 }));
}

describe('serverFetch when too many requests came', () => {
    it('asks in the page language to wait', async () => {
        refuseWith({ statusCode: 429, message: 'ThrottlerException: Too Many Requests' });

        await expect(serverFetch('/email/verify/token')).rejects.toMatchObject({
            message: rawText('de', 'anonymousAccount.save.errors.tooManyAttempts'),
            statusCode: 429,
        });
    });

    it('keeps the reason and the code a route gives itself', async () => {
        refuseWith({ statusCode: 429, message: 'One backup per day', code: 'BACKUP_LIMIT' });

        await expect(serverFetch('/account/backup')).rejects.toMatchObject({
            message: 'One backup per day',
            code: 'BACKUP_LIMIT',
        });
    });
});
