import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getAuthAccessCookie, requestHeaders, callApi } = vi.hoisted(() => ({
    getAuthAccessCookie: vi.fn(),
    requestHeaders: vi.fn(),
    callApi: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: requestHeaders }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie }));
vi.mock('@/lib/feature-flags/demo', () => ({ getDemoConfig: () => ({ enabled: false }) }));

import { POST } from './route';

const NEW_CHAT = { providerId: 'openrouter', title: 'How is my fleet?', model: 'gpt-5' };

/** The API's answer to the next call. */
function apiAnswers(status: number, body: unknown) {
    callApi.mockImplementation(async () => Response.json(body, { status }));
}

async function create(body: unknown, workspace: string | null = 'org:garden') {
    const headers = new Headers({ host: 'localhost:3000', 'content-type': 'application/json' });
    if (workspace) headers.set('x-ever-workspace', workspace);
    requestHeaders.mockResolvedValue(headers);
    const request = new NextRequest('http://localhost:3000/api/chat/conversations', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
    });
    return POST(request);
}

describe('POST /api/chat/conversations', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('fetch', callApi);
        getAuthAccessCookie.mockResolvedValue('session-token');
        apiAnswers(201, { id: 'conversation-1' });
    });

    it('creates the conversation as the signed-in person', async () => {
        const response = await create(NEW_CHAT);
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ id: 'conversation-1' });

        const [url, init] = callApi.mock.calls[0];
        expect(url).toMatch(/\/conversations$/);
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer session-token');
        expect(JSON.parse(init.body)).toEqual(NEW_CHAT);
    });

    it('refuses without a session before it calls the API', async () => {
        getAuthAccessCookie.mockResolvedValue(undefined);
        expect((await create(NEW_CHAT)).status).toBe(401);
        expect(callApi).not.toHaveBeenCalled();
    });

    it.each([
        ['org:garden', 'garden'],
        ['personal', '@personal'],
    ])('creates it in the workspace of the tab: %s', async (workspace, slug) => {
        await create(NEW_CHAT, workspace);
        const { headers } = callApi.mock.calls[0][1];
        expect(new Headers(headers).get('x-scope-slug')).toBe(slug);
    });

    it('refuses without a workspace', async () => {
        expect((await create(NEW_CHAT, null)).status).toBe(400);
        expect(callApi).not.toHaveBeenCalled();
    });

    it.each([400, 401, 403, 429])('passes a limit of the API on: %s', async (status) => {
        apiAnswers(status, { message: 'Refused', code: 'some_limit' });
        const response = await create(NEW_CHAT);
        expect(response.status).toBe(status);
        expect(await response.json()).toMatchObject({ code: 'some_limit' });
    });

    it('takes only what a new chat needs', async () => {
        await create({ ...NEW_CHAT, kind: 'agent', agentId: 'agent-1' });
        expect(JSON.parse(callApi.mock.calls[0][1].body)).toEqual(NEW_CHAT);

        expect((await create({ title: 5 })).status).toBe(400);
        expect(callApi).toHaveBeenCalledTimes(1);
    });
});
