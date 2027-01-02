import { globSync } from 'node:fs';
import { join, relative } from 'node:path';
import { normalizeAppPath } from 'next/dist/shared/lib/router/utils/app-paths';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALES } from './lib/constants';

const { getAuthFromRequestMock } = vi.hoisted(() => ({ getAuthFromRequestMock: vi.fn() }));

/** Next-intl does not load outside Next: this rewrites as it does with `localePrefix: 'never'`. */
async function rewriteToLocale(request: NextRequest) {
    const { NextResponse } = await import('next/server');
    const locale = request.cookies.get('NEXT_LOCALE')?.value ?? 'en';
    const path = `/${locale}${request.nextUrl.pathname}`.replace(/\/$/, '');
    const target = new URL(path, request.url);
    return NextResponse.rewrite(target, { request: { headers: request.headers } });
}

vi.mock('next-intl/middleware', () => ({ default: () => rewriteToLocale }));
vi.mock('./lib/auth', () => ({ getAuthFromRequest: getAuthFromRequestMock }));
vi.mock('./lib/constants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./lib/constants')>()),
    AUTH_SECRET: 'a-secret-only-this-spec-knows-0123456789',
}));

import proxy from './proxy';

const ORIGIN = 'https://app.example';
const SAVE_DIGEST = '40aa';
const DIGEST_PAGE = '/[locale]/settings/digest';
const APP_DIR = join(__dirname, 'app');

type Sent = Record<string, string>;

function post(path: string, headers: Sent): NextRequest {
    return new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers });
}

/** The page the proxy leads a request to, and the headers that page receives. */
async function routed(request: NextRequest) {
    const response = await proxy(request);
    const names = response.headers.get('x-middleware-override-headers')?.split(',') ?? [];
    const received = names.map((name) => [
        name,
        response.headers.get(`x-middleware-request-${name}`) ?? '',
    ]);
    const headers: Sent = Object.fromEntries(received);
    const rewrite = response.headers.get('x-middleware-rewrite');
    const page = rewrite && decodeURI(new URL(rewrite, ORIGIN).pathname);
    return { page, workspace: headers['x-ever-workspace'], headers, status: response.status };
}

/** What Next does with an action the page at `address` does not own: it posts it to `owner`. */
async function forwarded(address: string, owner: string, sent: Sent = {}) {
    const first = await routed(post(address, { 'next-action': SAVE_DIGEST, ...sent }));
    return post(owner, { ...first.headers, 'x-action-forwarded': '1' });
}

describe('proxy: a Server Action that Next forwards to the page owning it', () => {
    beforeEach(() => {
        getAuthFromRequestMock.mockResolvedValue({
            isAuthenticated: true,
            isExpired: false,
            token: null,
        });
    });

    it('stores the digest when the person has already gone on to Works', async () => {
        const result = await routed(await forwarded('/works', DIGEST_PAGE));

        expect(result.page).toBe('/en/settings/digest');
        expect(result.workspace).toBe('personal');
    });

    it('stores it in the Organization whose page the call was posted to', async () => {
        const result = await routed(await forwarded('/org/northwind/works', DIGEST_PAGE));

        expect(result.page).toBe('/en/settings/digest');
        expect(result.workspace).toBe('org:northwind');
    });

    it('leaves an unknown Organization to the API, which knows the members', async () => {
        const result = await routed(await forwarded('/org/no-such-team/works', DIGEST_PAGE));

        expect(result.workspace).toBe('org:no-such-team');
    });

    it('answers an address that names no possible Organization with 404', async () => {
        const first = await routed(post('/org/No Team/works', { 'next-action': SAVE_DIGEST }));

        expect(first.status).toBe(404);
    });

    it.each(LOCALES)('reaches the page in the language of the person: %s', async (locale) => {
        const call = await forwarded('/works', DIGEST_PAGE, { cookie: `NEXT_LOCALE=${locale}` });

        expect((await routed(call)).page).toBe(`/${locale}/settings/digest`);
    });

    it('reads the address when its brackets are encoded', async () => {
        const call = await forwarded('/works', '/%5Blocale%5D/settings/digest');

        expect((await routed(call)).page).toBe('/en/settings/digest');
    });

    it('reaches every page of the app, with its parameters and without its groups', async () => {
        const files = globSync('[[]locale]/**/page.tsx', { cwd: APP_DIR });
        const owners = files.map((file) =>
            normalizeAppPath(
                `/${relative('.', file)
                    .replaceAll('\\', '/')
                    .replace(/\.tsx$/, '')}`,
            ),
        );
        // A catch-all has dots in its pattern, and the proxy does not run on such an address.
        const throughProxy = owners.filter((owner) => !owner.includes('...'));
        expect(throughProxy.length).toBeGreaterThan(100);

        const lost: string[] = [];
        for (const owner of throughProxy) {
            const { page } = await routed(await forwarded('/org/northwind/works', owner));
            const expected = owner.replace('/[locale]', '/en');
            if (page !== expected) lost.push(`${owner} -> ${page}`);
        }
        expect(lost).toEqual([]);
    });

    it('does not believe a workspace that the proxy did not note itself', async () => {
        const call = await forwarded('/works', DIGEST_PAGE);
        call.headers.set('x-ever-workspace', 'org:northwind');
        expect((await routed(call)).workspace).toBe('personal');

        const note = call.headers.get('x-ever-action-workspace') ?? '';
        call.headers.set('x-ever-action-workspace', note.replace('personal', 'org:northwind'));
        expect((await routed(call)).page).not.toBe('/en/settings/digest');
    });

    it('accepts no note for another action, and none that was sent along', async () => {
        const call = await forwarded('/org/northwind/works', DIGEST_PAGE);
        const note = call.headers.get('x-ever-action-workspace') ?? '';
        call.headers.set('next-action', '40bb');
        expect((await routed(call)).page).not.toBe('/en/settings/digest');

        const sent = { 'next-action': SAVE_DIGEST, 'x-ever-action-workspace': note };
        const first = await routed(post('/works', sent));
        expect(first.headers['x-ever-action-workspace']).toMatch(/^personal\./);
    });

    it('leaves a forwarded call without any note where it is', async () => {
        const call = post(DIGEST_PAGE, { 'next-action': SAVE_DIGEST, 'x-action-forwarded': '1' });

        expect((await routed(call)).page).toBe('/en/[locale]/settings/digest');
    });

    it('sends a signed-out person to the sign-in page', async () => {
        const call = await forwarded('/org/northwind/works', DIGEST_PAGE);
        getAuthFromRequestMock.mockResolvedValue({ isAuthenticated: false, isExpired: false });

        const response = await proxy(call);

        expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/login');
    });

    it('notes nothing on a request that is no Server Action', async () => {
        const { headers } = await routed(post('/works', {}));

        expect(headers).not.toHaveProperty('x-ever-action-workspace');
    });
});
