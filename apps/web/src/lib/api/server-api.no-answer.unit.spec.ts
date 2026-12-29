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
import { upstreamPullRequestsAPI } from './upstream-pull-requests';

const TRY_AGAIN = rawText('pl', 'api.errors.noAnswer');
const LOOK_FIRST = rawText('pl', 'api.errors.noAnswerToChange');
const FAILED = rawText('pl', 'api.errors.serverFailed');
const FAILED_LOOK_FIRST = rawText('pl', 'api.errors.serverFailedToChange');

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

describe('serverFetch with an answer that gives no reason', () => {
    const unexpected = () =>
        Response.json({ statusCode: 500, message: 'Internal server error' }, { status: 500 });
    const gatewayPage = (status: number) =>
        new Response('<html><h1>nginx</h1></html>', { status, statusText: 'Bad Gateway' });

    it('says in the page language that the server failed', async () => {
        fetchMock.mockResolvedValue(unexpected());

        const error = await errorOf(serverFetch('/goals'));

        expect(error).toBeInstanceOf(ApiResponseError);
        expect(error).toMatchObject({ message: FAILED, statusCode: 500 });
    });

    it('asks to look for the change first after a change that failed', async () => {
        fetchMock.mockResolvedValue(unexpected());

        await expect(serverFetch('/goals/1', { method: 'PATCH' })).rejects.toThrow(
            FAILED_LOOK_FIRST,
        );
    });

    it('asks to try again after a POST that changes nothing', async () => {
        fetchMock.mockResolvedValue(unexpected());
        const request = serverFetch('/auth/login', { method: 'POST', changesNothing: true });

        await expect(request).rejects.toThrow(FAILED);
    });

    it.each([502, 503, 504])(
        'says after the page of a gateway (%i) that no answer came',
        async (status) => {
            fetchMock.mockImplementation(async () => gatewayPage(status));

            await expect(serverFetch('/goals')).rejects.toMatchObject({
                message: TRY_AGAIN,
                statusCode: status,
            });
            await expect(serverFetch('/goals/1', { method: 'DELETE' })).rejects.toThrow(LOOK_FIRST);
        },
    );

    it.each([
        [502, 'Bad Gateway'],
        [503, 'Service Unavailable'],
        [504, 'Gateway Timeout'],
    ])('takes the usual text of %i for no reason', async (status, message) => {
        fetchMock.mockResolvedValue(Response.json({ statusCode: status, message }, { status }));

        await expect(serverFetch('/goals')).rejects.toThrow(TRY_AGAIN);
    });

    it('keeps the original text for the code and in the log', async () => {
        fetchMock.mockResolvedValue(unexpected());

        const error = await errorOf(serverFetch('/goals'));

        expect(error).toMatchObject({
            cause: { message: 'Internal server error', statusCode: 500 },
            details: { message: 'Internal server error' },
        });
        expect(logged).toHaveBeenCalledWith(
            'API Error:',
            expect.objectContaining({ message: 'Internal server error' }),
        );
    });

    it('keeps the code of an unexpected error', async () => {
        const answer = { message: 'Internal server error', code: 'RUN_LOST' };
        fetchMock.mockResolvedValue(Response.json(answer, { status: 500 }));

        const error = await errorOf(serverFetch('/goals'));

        expect(error).toMatchObject({ message: FAILED, code: 'RUN_LOST' });
    });

    it('writes the status of a gateway page to the log', async () => {
        fetchMock.mockResolvedValue(gatewayPage(502));

        await errorOf(serverFetch('/goals'));

        expect(logged).toHaveBeenCalledWith(
            'API Error:',
            expect.objectContaining({ statusCode: 502, message: expect.stringContaining('502') }),
        );
    });
});

describe('serverFetch with a refusal the caller expects', () => {
    const noAppWork = {
        status: 'error',
        code: 'notAppWork',
        message: 'Work 1 is not an App Work.',
    };

    it('hands it over without an error in the log', async () => {
        fetchMock.mockResolvedValue(Response.json(noAppWork, { status: 422 }));

        const error = await errorOf(upstreamPullRequestsAPI.eligibility('work-1', 'task-1'));

        expect(error).toMatchObject({ statusCode: 422, code: 'notAppWork' });
        expect(logged).not.toHaveBeenCalled();
        expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('expectedCodes');
    });

    it('still writes every other refusal of the same question to the log', async () => {
        const answer = { ...noAppWork, code: 'upstreamUnreadable' };
        fetchMock.mockResolvedValue(Response.json(answer, { status: 422 }));

        await errorOf(upstreamPullRequestsAPI.eligibility('work-1', 'task-1'));

        expect(logged).toHaveBeenCalledWith('API Error:', answer);
    });

    it('writes it to the log for a question that does not expect it', async () => {
        fetchMock.mockResolvedValue(Response.json(noAppWork, { status: 422 }));

        await errorOf(serverFetch('/works/work-1/app/builds'));

        expect(logged).toHaveBeenCalledWith('API Error:', noAppWork);
    });
});

describe('serverFetch with another failure', () => {
    it.each([
        [500, { message: 'The import stopped at row 12' }],
        [502, { message: 'GitHub is not reachable' }],
        [503, { message: 'The demo is full' }],
        [400, { message: 'Internal server error' }],
    ])('keeps the reason of an answer with status %i', async (status, answer) => {
        fetchMock.mockResolvedValue(Response.json(answer, { status }));

        await expect(serverFetch('/goals', { method: 'POST' })).rejects.toThrow(answer.message);
    });

    it('leaves a 503 with a code to the code that knows it', async () => {
        fetchMock.mockResolvedValue(Response.json({ code: 'NOT_CONFIGURED' }, { status: 503 }));

        const error = await errorOf(serverFetch('/goals'));

        expect(error).toMatchObject({ code: 'NOT_CONFIGURED', statusCode: 503 });
        expect(error).toHaveProperty('message', expect.stringContaining('503'));
    });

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
