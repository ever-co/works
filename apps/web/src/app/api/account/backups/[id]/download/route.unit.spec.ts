import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth/cookies', () => ({
    getAuthAccessCookie: vi.fn(async () => 'fake-jwt'),
}));

vi.mock('@/lib/constants', () => ({
    API_URL: 'http://api.example',
}));

import { getAuthAccessCookie } from '@/lib/auth/cookies';
import { GET } from './route';

const PATH = 'http://web.example/api/account/backups/backup-1/download';

function download(query: string) {
    const headers = new Headers({ 'x-scope-slug': 'attacker-supplied-yo' });
    const params = Promise.resolve({ id: 'backup-1' });
    return GET(new NextRequest(`${PATH}${query}`, { headers }), { params });
}

describe('GET /api/account/backups/:id/download', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        process.env.WEB_URL = 'http://web.example';
        fetchMock = vi.fn(
            async () =>
                new Response('zip-bytes', {
                    status: 200,
                    headers: {
                        'content-disposition': 'attachment; filename="acme-2026-12-20.zip"',
                        'content-length': '9',
                        'x-checksum-sha256': 'abc123',
                        'set-cookie': 'session=upstream',
                    },
                }),
        );
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
        delete process.env.WEB_URL;
    });

    function upstream() {
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        return { url, headers: new Headers(init.headers) };
    }

    it('asks for the file in the workspace of the page, with the link token only', async () => {
        const response = await download('?token=link-token&scope=org:ever&other=1');

        expect(response.status).toBe(200);
        const { url, headers } = upstream();
        expect(url).toBe('http://api.example/account/backups/backup-1/download?token=link-token');
        expect(headers.get('x-scope-slug')).toBe('ever');
        expect(headers.get('Authorization')).toBe('Bearer fake-jwt');
    });

    it('hands the file over with its name, size and checksum, and no other header', async () => {
        const response = await download('?token=link-token');

        expect(await response.text()).toBe('zip-bytes');
        expect(response.headers.get('content-disposition')).toContain('acme-2026-12-20.zip');
        expect(response.headers.get('content-length')).toBe('9');
        expect(response.headers.get('x-checksum-sha256')).toBe('abc123');
        expect(response.headers.get('set-cookie')).toBeNull();
    });

    it('gives the file a name of its own when the API sends none', async () => {
        fetchMock.mockResolvedValueOnce(new Response('zip-bytes', { status: 200 }));

        const response = await download('?token=link-token');

        expect(response.headers.get('content-disposition')).toBe(
            'attachment; filename="everworks-backup.zip"',
        );
    });

    it('lets the API refuse a visitor who is signed out', async () => {
        vi.mocked(getAuthAccessCookie).mockResolvedValueOnce(undefined);
        fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));

        const response = await download('?token=link-token');

        expect(upstream().headers.has('Authorization')).toBe(false);
        expect(response.status).toBe(401);
    });

    it('passes a refusal on and never presents it as a file', async () => {
        fetchMock.mockResolvedValueOnce(new Response('{"code":"gone"}', { status: 410 }));

        const response = await download('?token=link-token');

        expect(response.status).toBe(410);
        expect(response.headers.get('content-disposition')).toBeNull();
    });

    it('refuses a workspace it cannot read before asking the API', async () => {
        const response = await download('?token=link-token&scope=garbage');

        expect(response.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
