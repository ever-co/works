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
                locale: 'pl',
                messages: localeMessages('pl'),
                namespace: namespace as 'api.errors',
            }),
    };
});
vi.mock('../feature-flags/demo', () => ({ getDemoConfig: vi.fn() }));
vi.mock('../auth/cookies', () => ({ getAuthAccessCookie: async () => 'access-token' }));
vi.mock('../constants', () => ({
    ALLOWED_REDIRECT_URLS: ['app.example'],
    API_URL: 'https://api.example',
    LOCALES: ['en', 'pl'],
    ROUTES: { DASHBOARD: '/' },
    WEB_URL: 'https://app.example',
}));

import { NoAnswerError } from '../no-answer-error';
import { BROWSER_WORKSPACE_SCOPE_HEADER } from '../workspace-scope';
import { ApiResponseError, serverFetch, serverMutation } from './server-api';

const TRY_AGAIN = rawText('pl', 'api.errors.noAnswer');
const LOOK_FIRST = rawText('pl', 'api.errors.noAnswerToChange');

const lostConnection = () => new TypeError('fetch failed');
const timeLimit = () =>
    new DOMException('The operation was aborted due to timeout', 'TimeoutError');

const fetchMock = vi.fn();
const logged = vi.spyOn(console, 'error');

beforeEach(() => {
    fetchMock.mockReset();
    logged.mockReset().mockImplementation(() => undefined);
    vi.stubGlobal('fetch', fetchMock);
});

async function errorOf(request: Promise<unknown>): Promise<unknown> {
    return request.then(
        () => null,
        (error: unknown) => error,
    );
}

describe('serverFetch without an answer', () => {
    it.each([
        ['the connection is lost', lostConnection()],
        ['the time limit is reached', timeLimit()],
    ])('asks in the page language to try again when %s', async (_case, original) => {
        fetchMock.mockRejectedValue(original);

        const error = await errorOf(serverFetch('/goals'));

        expect(error).toBeInstanceOf(NoAnswerError);
        expect(error).toMatchObject({ message: TRY_AGAIN, cause: original });
        expect(logged).toHaveBeenCalledWith(expect.any(String), original);
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'delete'])(
        'asks to look for the change first after a %s',
        async (method) => {
            fetchMock.mockRejectedValue(lostConnection());

            await expect(serverFetch('/goals/1', { method })).rejects.toThrow(LOOK_FIRST);
        },
    );

    it('asks to try again after a POST that changes nothing', async () => {
        fetchMock.mockRejectedValue(lostConnection());
        const request = serverMutation({
            endpoint: '/auth/login',
            data: {},
            method: 'POST',
            wrapInData: false,
            changesNothing: true,
        });

        await expect(request).rejects.toThrow(TRY_AGAIN);
        expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('changesNothing');
    });

    it('sees a connection that breaks in the middle of the answer', async () => {
        const answer = new Response('{}');
        vi.spyOn(answer, 'text').mockRejectedValue(new TypeError('terminated'));
        fetchMock.mockResolvedValue(answer);

        await expect(serverFetch('/goals')).rejects.toThrow(TRY_AGAIN);
    });

    it('stays the kind of error that says the API is down', async () => {
        fetchMock.mockRejectedValue(lostConnection());

        await expect(serverFetch('/goals')).rejects.toBeInstanceOf(TypeError);
    });
});

describe('serverFetch with another failure', () => {
    it('shows the reason the API gives', async () => {
        fetchMock.mockResolvedValue(Response.json({ message: 'Goal is locked' }, { status: 409 }));

        const error = await errorOf(serverFetch('/goals/1', { method: 'DELETE' }));

        expect(error).toBeInstanceOf(ApiResponseError);
        expect(error).toMatchObject({ message: 'Goal is locked', statusCode: 409 });
    });

    it.each([
        ['a request the caller gave up', new DOMException('Aborted', 'AbortError')],
        ['a mistake in the address', new TypeError('Failed to parse URL from /goals')],
    ])('leaves %s as it is', async (_case, original) => {
        fetchMock.mockRejectedValue(original);

        expect(await errorOf(serverFetch('/goals'))).toBe(original);
    });
});
