import { describe, expect, it, vi } from 'vitest';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest, NextResponse } from 'next/server';

/**
 * Which addresses reach the proxy, asked of Next itself: it reads `config.matcher` in its own way.
 * A page that the proxy does not see gets no language, so it ends at "Page not found".
 */

vi.mock('next-intl/middleware', () => ({ default: () => async () => NextResponse.next() }));
vi.mock('./lib/auth', () => ({
    getAuthFromRequest: vi.fn(async () => ({ isAuthenticated: false })),
}));

const APP = 'https://app.example.com';

async function reachesProxy(path: string): Promise<boolean> {
    const { config } = await import('./proxy');
    return unstable_doesMiddlewareMatch({ config, url: `${APP}${path}` });
}

/** A signed-out visitor is sent away from a page to sign in first, and gets a file as it is. */
async function isPageForProxy(path: string): Promise<boolean> {
    const { default: proxy } = await import('./proxy');
    const response = await proxy(new NextRequest(`${APP}${path}`));
    const target = response.headers.get('location') ?? '';
    return target.includes('/login');
}

describe('the addresses that reach the proxy', () => {
    it.each([
        '/',
        '/works/1',
        '/works/1/kb/brand/voice.md',
        '/works/1/kb/brand/v2.1.md',
        '/works/1/kb/brand/Node.js.md',
        '/works/1/kb/brand/Dr.%20No.md',
        '/works/1/kb/embed/brand/v2.1.md',
        '/works/1/kb/brand/v2.1.md?_rsc=1a2b3',
        '/works/1/kb/brand/v2.1.md?x=1.png',
    ])('%s does', async (path) => {
        expect(await reachesProxy(path)).toBe(true);
    });

    it.each([
        '/favicon.ico',
        '/logo-light.png',
        '/auth-default.lottie',
        '/manifest.webmanifest',
        '/flags/de.svg',
        '/notes.md.png',
        '/works/1/kb/brand/voice.MD',
        '/api/works',
        '/api/files/v2.1.md',
        '/_next/static/chunks/app.1a2b.js',
        '/_vercel/insights/script.js',
    ])('%s does not', async (path) => {
        expect(await reachesProxy(path)).toBe(false);
    });

    it.each([
        ['/works/1/kb/brand/voice.md', true],
        ['/works/1/kb/brand/v2.1.md', true],
        ['/works/1/kb/brand/x.md.z.md', true],
        ['/works/1/kb/brand/voice.MD', false],
        ['/notes.md.png', false],
        ['/api/files/v2.1.md', false],
        ['/logo-light.png', false],
    ])('%s is a page for both rules of the proxy: %s', async (path, isPage) => {
        expect(await reachesProxy(path)).toBe(isPage);
        expect(await isPageForProxy(path)).toBe(isPage);
    });
});
