import { describe, expect, it, vi } from 'vitest';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';

/**
 * Which addresses reach the proxy, asked of Next itself: it reads `config.matcher` in its own way.
 * A page that the proxy does not see gets no language, so it ends at "Page not found".
 */

vi.mock('next-intl/middleware', () => ({ default: () => vi.fn() }));
vi.mock('./lib/auth', () => ({ getAuthFromRequest: vi.fn() }));

async function reachesProxy(path: string): Promise<boolean> {
    const { config } = await import('./proxy');
    return unstable_doesMiddlewareMatch({ config, url: `https://app.example.com${path}` });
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
        '/api/works',
        '/api/files/v2.1.md',
        '/_next/static/chunks/app.1a2b.js',
        '/_vercel/insights/script.js',
    ])('%s does not', async (path) => {
        expect(await reachesProxy(path)).toBe(false);
    });
});
