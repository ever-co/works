import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { getAuthAccessCookie } = vi.hoisted(() => ({ getAuthAccessCookie: vi.fn() }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie }));
vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.example' }));

import { POST } from './route';
import { DELETE, PATCH } from './[id]/route';

const LIST = 'http://api.example/admin/plugins/allowlist';
const ID = '11111111-2222-4333-8444-555555555555';
const NEW_ENTRY = JSON.stringify({
    packageName: '@some-vendor/cool-plugin',
    versionRange: '^2.0.0',
});
const SWITCH_OFF = JSON.stringify({ enabled: false });

const JSON_BODY = { 'content-type': 'application/json' };

function requestOf(
    method: string,
    body?: BodyInit,
    headers: Record<string, string> = JSON_BODY,
): NextRequest {
    return new NextRequest('http://web.example/allowlist', { method, body, headers });
}

function contextOf(id: string) {
    return { params: Promise.resolve({ id }) };
}

const CHANGES: [string, () => Promise<Response>][] = [
    ['adding a package', () => POST(requestOf('POST', NEW_ENTRY))],
    ['switching an entry', () => PATCH(requestOf('PATCH', SWITCH_OFF), contextOf(ID))],
    ['removing an entry', () => DELETE(requestOf('DELETE'), contextOf(ID))],
];

describe('/api/admin/plugins/allowlist', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        getAuthAccessCookie.mockResolvedValue('session-token');
        fetchMock.mockResolvedValue(Response.json({ id: ID }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it("adds a package with the person's own session", async () => {
        fetchMock.mockResolvedValue(Response.json({ id: ID }, { status: 201 }));

        const response = await POST(requestOf('POST', NEW_ENTRY));

        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe(LIST);
        expect(init.method).toBe('POST');
        expect(init.body).toBe(NEW_ENTRY);
        expect(init.headers.get('Authorization')).toBe('Bearer session-token');
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ id: ID });
    });

    it('switches an entry on or off', async () => {
        await PATCH(requestOf('PATCH', SWITCH_OFF), contextOf(ID));

        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe(`${LIST}/${ID}`);
        expect(init.method).toBe('PATCH');
        expect(init.body).toBe(SWITCH_OFF);
    });

    it('removes an entry, which the API answers without a text', async () => {
        fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

        const response = await DELETE(requestOf('DELETE'), contextOf(ID));

        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe(`${LIST}/${ID}`);
        expect(init.method).toBe('DELETE');
        expect(response.status).toBe(204);
        expect(await response.text()).toBe('');
    });

    it.each(CHANGES)(
        "gives the API's refusal back when somebody else tries %s",
        async (_change, send) => {
            const refusal = { message: 'Platform admin access required', statusCode: 403 };
            fetchMock.mockResolvedValue(Response.json(refusal, { status: 403 }));

            const response = await send();

            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(response.status).toBe(403);
            expect(await response.json()).toEqual(refusal);
        },
    );

    it.each(CHANGES)('refuses somebody who is signed out: %s', async (_change, send) => {
        getAuthAccessCookie.mockResolvedValue(undefined);

        const response = await send();

        expect(response.status).toBe(401);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        ['plain text', NEW_ENTRY, { 'content-type': 'text/plain' }],
        [
            'plain text that names JSON',
            NEW_ENTRY,
            { 'content-type': 'text/plain; note=application/json' },
        ],
        ['a form', NEW_ENTRY, { 'content-type': 'application/x-www-form-urlencoded' }],
        ['a body without a type', new Blob([NEW_ENTRY]), {}],
    ])('takes JSON only, so it refuses %s', async (_kind, body, headers) => {
        const response = await POST(requestOf('POST', body, headers));

        expect(response.status).toBe(415);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('takes JSON only when an entry is switched, too', async () => {
        const plainText = requestOf('PATCH', SWITCH_OFF, { 'content-type': 'text/plain' });

        const response = await PATCH(plainText, contextOf(ID));

        expect(response.status).toBe(415);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('takes JSON that names its letters', async () => {
        const headers = { 'content-type': 'application/json; charset=utf-8' };

        await POST(requestOf('POST', NEW_ENTRY, headers));

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('keeps a slash of an id inside its part of the address', async () => {
        await DELETE(requestOf('DELETE'), contextOf('a/../../users'));

        expect(fetchMock.mock.calls[0][0]).toBe(`${LIST}/a%2F..%2F..%2Fusers`);
    });

    it.each(['.', '..'])('asks nothing when the id is %s', async (dots) => {
        const response = await DELETE(requestOf('DELETE'), contextOf(dots));

        expect(response.status).toBe(404);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
