import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth/cookies', () => ({
    getAuthAccessCookie: vi.fn(async () => 'fake-jwt'),
}));

vi.mock('@/lib/constants', () => ({
    API_URL: 'http://api.example',
}));

import { GET } from './route';

/**
 * The download runs in the workspace the tab shows, carries every value of a
 * filter, and brings a refusal back to the page with its limit.
 */
function request(query: string, selector: string | null = 'org:garden') {
    const headers = new Headers({ 'x-scope-slug': 'attacker-supplied' });
    if (selector) headers.set('x-ever-workspace', selector);
    return new NextRequest(`http://web.example/api/runs/export${query}`, { headers });
}

describe('GET /api/runs/export (web route)', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        process.env.WEB_URL = 'http://web.example';
        fetchMock = vi.fn(
            async () =>
                new Response('startedAt\n', {
                    status: 200,
                    headers: { 'content-disposition': 'attachment; filename="runs-2026-11.csv"' },
                }),
        );
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        delete process.env.WEB_URL;
    });

    it('passes every filter value and the workspace on, and nothing else', async () => {
        const response = await GET(
            request('?granularity=month&status=failed&status=cancelled&userId=someone'),
        );

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        const headers = new Headers(init.headers);
        expect(url).toBe(
            'http://api.example/runs/export?granularity=month&status=failed&status=cancelled',
        );
        expect(headers.get('x-scope-slug')).toBe('garden');
        expect(headers.get('Authorization')).toBe('Bearer fake-jwt');
        expect(response.headers.get('content-disposition')).toBe(
            'attachment; filename="runs-2026-11.csv"',
        );
        expect(await response.text()).toBe('startedAt\n');
    });

    it('takes the last days, the reason and the tool the list is filtered by along', async () => {
        const query = '?windowDays=30&failureCode=timeout&tool=search.query';

        await GET(request(query));

        expect(fetchMock.mock.calls[0][0]).toBe(`http://api.example/runs/export${query}`);
    });

    it('brings a refusal back with its code and limit', async () => {
        const refusal = {
            code: 'runs.exportTooLarge',
            reason: 'rows',
            limit: 50_000,
            actual: 50_001,
            message: 'That is more than 50000 runs.',
        };
        fetchMock.mockResolvedValue(Response.json({ ...refusal, stack: 'x' }, { status: 400 }));

        const response = await GET(request('?granularity=month'));

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: 'Failed to export runs', ...refusal });
    });

    it('answers 400 without a workspace and never asks the API', async () => {
        const response = await GET(request('?granularity=month', null));

        expect(response.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
