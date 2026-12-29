import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { getAuthAccessCookie } = vi.hoisted(() => ({ getAuthAccessCookie: vi.fn() }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie }));
vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.example' }));

import { BROWSER_WORKSPACE_SCOPE_HEADER, serializeWorkspaceScope } from '@/lib/workspace-scope';
import { GET, POST } from './route';

const PERSONAL = {
    [BROWSER_WORKSPACE_SCOPE_HEADER]: serializeWorkspaceScope({ kind: 'personal' }),
};

function requestOf(method: string, body?: string, headers: HeadersInit = PERSONAL): NextRequest {
    return new NextRequest('http://web.example/api/ingest', { method, body, headers });
}

function contextOf(source: string) {
    return { params: Promise.resolve({ source }) };
}

describe('/api/ingest/sources/:source/backfill', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        getAuthAccessCookie.mockResolvedValue('session-token');
        fetchMock.mockResolvedValue(Response.json({ supported: true, running: false }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it("asks the API with the person's own session", async () => {
        const response = await GET(requestOf('GET'), contextOf('tracker-connector'));

        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe('http://api.example/ingest/sources/tracker-connector/backfill');
        expect(init.body).toBeUndefined();
        expect(init.headers.get('Authorization')).toBe('Bearer session-token');
        expect(await response.json()).toEqual({ supported: true, running: false });
    });

    it('hands the choice on, and the reason of a refusal back', async () => {
        const refusal = { code: 'source_backfill_running', message: 'Being brought in already.' };
        fetchMock.mockResolvedValue(Response.json(refusal, { status: 409 }));
        const choice = JSON.stringify({ days: 90, cursor: 'page-21' });

        const response = await POST(requestOf('POST', choice), contextOf('tracker-connector'));

        expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: choice });
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(refusal);
    });

    it.each([
        ['nobody is signed in', () => getAuthAccessCookie.mockResolvedValue(null), 'a', 401],
        ['the source would lead elsewhere', () => undefined, '..', 404],
    ])('asks nothing when %s', async (_case, arrange, source, status) => {
        arrange();

        const response = await POST(requestOf('POST', '{"days":7}'), contextOf(source));

        expect(response.status).toBe(status);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a request without the workspace of the page', async () => {
        const response = await POST(requestOf('POST', '{"days":7}', {}), contextOf('a'));

        expect(response.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
