import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.test/api' }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie: async () => 'token' }));

import { GET } from './route';

async function addressAskedFor(query: string): Promise<string> {
    const upstream = vi.fn(async (_: string) => new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', upstream);
    const request = new NextRequest(`http://web.test/api/works/w1/kb/inheritable${query}`);
    await GET(request, { params: Promise.resolve({ id: 'w1' }) });
    return upstream.mock.calls[0][0];
}

describe("GET /api/works/:id/kb/inheritable, the Organization's documents for a Work", () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it('asks for all of them without a search', async () => {
        const address = await addressAskedFor('');
        expect(address).toBe('http://api.test/api/works/w1/kb/inheritable');
    });

    it('passes the search on, and nothing else', async () => {
        const address = await addressAskedFor('?q=refund+rule&searchBody=true&orgId=o9');
        expect(address).toBe(
            'http://api.test/api/works/w1/kb/inheritable?q=refund+rule&searchBody=true',
        );
    });
});
