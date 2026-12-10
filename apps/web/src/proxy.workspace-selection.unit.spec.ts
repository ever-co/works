import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
    encodeWorkspaceSelection,
    workspaceSelectionCookieName,
    workspaceSelectionOwner,
} from './lib/workspace-selection';
import type { WorkspaceScope } from './lib/workspace-scope';

const { getAuthFromRequestMock, intlMock } = vi.hoisted(() => ({
    getAuthFromRequestMock: vi.fn(),
    // next-intl answers a NextResponse, whose cookie jar the proxy writes to.
    intlMock: vi.fn(async (_request: unknown) => {
        const { NextResponse } = await import('next/server');
        return new NextResponse(null, { status: 200 });
    }),
}));

vi.mock('next-intl/middleware', () => ({ default: () => intlMock }));
vi.mock('./lib/auth', () => ({ getAuthFromRequest: getAuthFromRequestMock }));

import proxy from './proxy';

const ORIGIN = 'https://app.example';

function jwt(payload: Record<string, unknown>): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

const TOKEN = jwt({ sub: 'user-1', exp: 4_102_444_800 });

async function selectionCookie(scope: WorkspaceScope, token = TOKEN): Promise<string> {
    const value = encodeWorkspaceSelection(await workspaceSelectionOwner(token), scope);
    return `${workspaceSelectionCookieName()}=${encodeURIComponent(value)}`;
}

function request(
    path: string,
    {
        cookie,
        referer,
        method = 'GET',
        headers = {},
    }: {
        cookie?: string;
        referer?: string;
        method?: string;
        headers?: Record<string, string>;
    } = {},
): NextRequest {
    const all = new Headers(headers);
    if (cookie) all.set('cookie', cookie);
    if (referer) all.set('referer', referer);
    return new NextRequest(`${ORIGIN}${path}`, { method, headers: all });
}

describe('proxy — the selected workspace sticks', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.clearAllMocks();
        getAuthFromRequestMock.mockResolvedValue({
            isAuthenticated: true,
            isExpired: false,
            token: TOKEN,
            isOpaqueToken: false,
        });
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // Symptom 3: a new tab, a bookmark of the home page, the landing after a
    // sign-in other than the password form.
    it('opens the home page in the selected Organization, keeping the query', async () => {
        const response = await proxy(
            request('/?tab=open', {
                cookie: await selectionCookie({ kind: 'organization', slug: 'acme' }),
            }),
        );

        expect(response.status).toBe(307);
        expect(response.headers.get('location')).toBe(`${ORIGIN}/org/acme/dashboard?tab=open`);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('opens a link to a personal page where it points, without asking the account', async () => {
        const withSelection = await proxy(
            request('/works/1/items?tab=open', {
                cookie: await selectionCookie({ kind: 'organization', slug: 'acme' }),
            }),
        );
        const withoutSelection = await proxy(request('/agents/9'));

        expect(withSelection.status).not.toBe(307);
        expect(withoutSelection.status).not.toBe(307);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('opens the bare dashboard address in the selected Organization', async () => {
        const response = await proxy(
            request('/dashboard', {
                cookie: await selectionCookie({ kind: 'organization', slug: 'acme' }),
            }),
        );

        expect(response.headers.get('location')).toBe(`${ORIGIN}/org/acme/dashboard`);
    });

    // Symptom 2: a link that forgot the prefix, inside an Organization tab.
    it('keeps an Organization tab in its Organization when a link drops the prefix', async () => {
        const response = await proxy(
            request('/works/1/settings?_rsc=abc', {
                // Another tab switched to beta since; this tab is still in acme.
                cookie: await selectionCookie({ kind: 'organization', slug: 'beta' }),
                referer: `${ORIGIN}/org/acme/works/1`,
                headers: { rsc: '1' },
            }),
        );

        expect(response.status).toBe(307);
        expect(response.headers.get('location')).toBe(
            `${ORIGIN}/org/acme/works/1/settings?_rsc=abc`,
        );
    });

    it('keeps a personal tab personal', async () => {
        const response = await proxy(
            request('/missions', {
                cookie: await selectionCookie({ kind: 'organization', slug: 'acme' }),
                referer: `${ORIGIN}/dashboard`,
            }),
        );

        expect(response.status).toBe(200);
        expect(intlMock).toHaveBeenCalledTimes(1);
    });

    it('opens the personal workspace when that is the selection', async () => {
        const response = await proxy(
            request('/dashboard', { cookie: await selectionCookie({ kind: 'personal' }) }),
        );

        expect(response.status).toBe(200);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("ignores another account's selection left in the browser, and asks the account", async () => {
        fetchMock.mockResolvedValue(Response.json({ organizationSlug: null }, { status: 200 }));

        const response = await proxy(
            request('/dashboard', {
                cookie: await selectionCookie(
                    { kind: 'organization', slug: 'acme' },
                    jwt({ sub: 'someone-else' }),
                ),
            }),
        );

        expect(response.status).toBe(200);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(response.headers.get('set-cookie')).toMatch(
            /everworks_workspace=[0-9a-f]{32}\.personal/,
        );
    });

    it('reads the account selection once for a browser without one, and stores it', async () => {
        fetchMock.mockResolvedValue(
            Response.json(
                { tenantId: 't', organizationId: 'o', organizationSlug: 'acme' },
                { status: 200 },
            ),
        );

        const response = await proxy(request('/dashboard'));

        expect(response.status).toBe(307);
        expect(response.headers.get('location')).toBe(`${ORIGIN}/org/acme/dashboard`);
        expect(response.headers.get('set-cookie')).toMatch(
            /everworks_workspace=[0-9a-f]{32}\.org%3Aacme;.*HttpOnly/i,
        );
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toMatch(/\/users\/me\/scope$/);
        expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
        // Asked in the personal scope: the selection is the account's.
        expect(new Headers(init.headers).get('x-scope-slug')).toBe('@personal');
    });

    it('opens the page where it is, storing nothing, when the account cannot be read', async () => {
        fetchMock.mockRejectedValue(new Error('timeout'));

        const response = await proxy(request('/dashboard'));

        expect(response.status).toBe(200);
        expect(response.headers.get('set-cookie')).toBeNull();
    });

    it.each(['POST', 'PUT'])(
        'never redirects a %s (a Server Action posts to the page URL)',
        async (method) => {
            const response = await proxy(
                request('/works/1', {
                    method,
                    cookie: await selectionCookie({ kind: 'organization', slug: 'acme' }),
                }),
            );

            expect(response.status).toBe(200);
            expect(fetchMock).not.toHaveBeenCalled();
        },
    );

    it('leaves an Organization address alone', async () => {
        const response = await proxy(
            request('/org/acme/works/1', {
                cookie: await selectionCookie({ kind: 'organization', slug: 'beta' }),
            }),
        );

        expect(response.status).toBe(200);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does nothing for a signed-out visit', async () => {
        getAuthFromRequestMock.mockResolvedValue({ isAuthenticated: false, isExpired: false });

        const response = await proxy(request('/works/1'));

        expect(response.headers.get('location')).toMatch(/\/login$/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
