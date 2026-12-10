import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/cookies', () => ({
    getAuthAccessCookie: vi.fn(async () => 'fake-jwt'),
}));

vi.mock('@/lib/constants', () => ({
    API_URL: 'http://api.example',
}));

import { GET, POST } from './route';

function request(selector?: string) {
    const headers = new Headers({ 'x-scope-slug': 'attacker-supplied-yo' });
    if (selector) headers.set('x-ever-workspace', selector);
    return new Request('http://web.example/api/organizations', { headers }) as Parameters<
        typeof GET
    >[0];
}

describe('GET /api/organizations workspace scope', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchMock = vi.fn(
            async () =>
                new Response(JSON.stringify([]), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                }),
        );
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    // The list is the account's, whatever tab asks: an Organization tab's
    // selector must not reach the API, or a tab on a deleted Organization gets a
    // 404 instead of the list it needs to switch away.
    it.each([['org:ever'], ['personal'], [undefined]])(
        'asks for the account list in the personal scope (selector %s), overwriting spoofing',
        async (selector) => {
            const response = await GET(request(selector));

            expect(response.status).toBe(200);
            const init = fetchMock.mock.calls[0][1] as RequestInit;
            expect(new Headers(init.headers).get('authorization')).toBe('Bearer fake-jwt');
            expect(new Headers(init.headers).get('x-scope-slug')).toBe('@personal');
            expect(new Headers(init.headers).get('x-ever-workspace')).toBeNull();
        },
    );

    it('answers 401 without a session', async () => {
        const { getAuthAccessCookie } = await import('@/lib/auth/cookies');
        vi.mocked(getAuthAccessCookie).mockResolvedValueOnce(undefined);

        const response = await GET(request('org:ever'));

        expect(response.status).toBe(401);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('POST /api/organizations workspace scope', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchMock = vi.fn(
            async () =>
                new Response(JSON.stringify({ id: 'o1', slug: 'acme' }), {
                    status: 201,
                    headers: { 'content-type': 'application/json' },
                }),
        );
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    // Creating an Organization is the account's act: from a tab on a deleted
    // Organization the switcher's "Create Organization" must still work.
    it.each([['org:gone'], ['personal'], [undefined]])(
        'creates in the personal scope (selector %s), overwriting spoofing',
        async (selector) => {
            const headers = new Headers({
                'x-scope-slug': 'attacker-supplied-yo',
                'content-type': 'application/json',
            });
            if (selector) headers.set('x-ever-workspace', selector);
            const response = await POST(
                new Request('http://web.example/api/organizations', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ name: 'Acme' }),
                }) as Parameters<typeof POST>[0],
            );

            expect(response.status).toBe(201);
            const init = fetchMock.mock.calls[0][1] as RequestInit;
            const sent = new Headers(init.headers);
            expect(sent.get('authorization')).toBe('Bearer fake-jwt');
            expect(sent.get('x-scope-slug')).toBe('@personal');
            expect(sent.get('x-ever-workspace')).toBeNull();
            expect(init.body).toBe(JSON.stringify({ name: 'Acme' }));
        },
    );
});
