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
import { fleetAPI } from './fleet';
import { settledLoadErrorText } from './load-error-text';

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', fetchMock);
});

/** The reason a page shows for the answer, null when the list was read. */
async function reasonFor(read: () => Promise<unknown>): Promise<string | null> {
    const [result] = await Promise.allSettled([read()]);
    return settledLoadErrorText(result);
}

const READS = [
    ['every computer', () => fleetAPI.needsALook()],
    ['one computer', () => fleetAPI.nodeNeedsALook('n1')],
] as const;

describe.each(READS)('why the list of what needs a look did not load, for %s', (_name, read) => {
    it.each([
        ['serverFailed', 500, 'Internal server error'],
        ['noAnswer', 503, 'Service Unavailable'],
    ])('is the text of the page language (%s)', async (key, status, message) => {
        const body = JSON.stringify({ statusCode: status, message });
        fetchMock.mockResolvedValue(new Response(body, { status }));

        expect(await reasonFor(read)).toBe(rawText('de', `api.errors.${key}`));
    });

    it('is the reason of the API when it gives one', async () => {
        const body = JSON.stringify({ statusCode: 403, message: 'Not a member of the team' });
        fetchMock.mockResolvedValue(new Response(body, { status: 403 }));

        expect(await reasonFor(read)).toBe('Not a member of the team');
    });

    it('is not there when the list was read', async () => {
        fetchMock.mockResolvedValue(new Response('[]', { status: 200 }));

        expect(await reasonFor(read)).toBeNull();
    });
});
