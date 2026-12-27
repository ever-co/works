// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({
    headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7', cookie: 'session=own' }),
    cookies: async () => {
        throw new Error('a published view reads no cookie');
    },
}));

import { POST } from '@/app/api/share/session/route';
import { GET } from '@/app/api/share/board/route';
import { NextRequest } from 'next/server';

const ORIGIN = 'https://app.example.com';

describe('the public routes behind a share link', () => {
    const fetchMock = vi.fn<typeof fetch>();

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        fetchMock.mockReset();
        vi.unstubAllGlobals();
    });

    it('trade the token in a body, for the visitor and without their cookie', async () => {
        fetchMock.mockResolvedValueOnce(Response.json({ viewSession: 'session-1' }));
        const response = await POST(
            new NextRequest(`${ORIGIN}/api/share/session`, {
                method: 'POST',
                body: JSON.stringify({ token: 'tok-123' }),
                headers: { cookie: 'session=own' },
            }),
        );

        expect(await response.json()).toEqual({ viewSession: 'session-1' });
        const [address, init] = fetchMock.mock.calls[0];
        expect(String(address)).toMatch(/\/api\/public\/shared-view\/sessions$/);
        expect(init?.body).toBe('{"token":"tok-123"}');
        expect(init?.headers).toEqual({
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.7',
        });
    });

    it('pass a refusal on as it is and let nobody store it', async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                { message: 'shared_view_throttled' },
                { status: 429, headers: { 'Retry-After': '60', 'Set-Cookie': 'a=b' } },
            ),
        );
        const response = await GET(
            new NextRequest(`${ORIGIN}/api/share/board`, {
                headers: { authorization: 'Bearer session-1' },
            }),
        );

        expect(response.status).toBe(429);
        expect(response.headers.get('Retry-After')).toBe('60');
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
        expect(response.headers.get('Set-Cookie')).toBeNull();
    });

    it('ask the API about a request without a token too, so that it answers like a wrong link', async () => {
        const notActive = { message: 'shared_view_not_active' };
        fetchMock.mockResolvedValueOnce(Response.json(notActive, { status: 404 }));
        const response = await POST(
            new NextRequest(`${ORIGIN}/api/share/session`, { method: 'POST', body: 'no json' }),
        );

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual(notActive);
    });

    it('answer that the view is unavailable when the API cannot be reached', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('unreachable'));
        const response = await GET(new NextRequest(`${ORIGIN}/api/share/board`));

        expect(response.status).toBe(503);
    });
});
