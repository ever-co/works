import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { API_SCOPE_HEADER, BROWSER_WORKSPACE_SCOPE_HEADER } from '@/lib/workspace-scope';

vi.mock('@/lib/auth/cookies', () => ({
    getAuthAccessCookie: vi.fn(async () => 'fake-jwt'),
}));

vi.mock('@/lib/constants', () => ({
    API_URL: 'http://api.example',
}));

import { POST } from './route';

const BODY = JSON.stringify({ documentIds: ['6f1c2a4e-3b7d-4c9a-8e21-0000000000d1'] });

function request(selector?: string) {
    const headers = new Headers({ 'content-type': 'application/json' });
    if (selector) headers.set(BROWSER_WORKSPACE_SCOPE_HEADER, selector);
    return new NextRequest('http://web.example/api/knowledge/documents/export', {
        method: 'POST',
        headers,
        body: BODY,
    });
}

describe('POST /api/knowledge/documents/export', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchMock = vi.fn(
            async () =>
                new Response('PK', {
                    status: 200,
                    headers: {
                        'content-type': 'application/zip',
                        'content-disposition': 'attachment; filename="Playbooks.zip"',
                        'x-export-missing': '1',
                    },
                }),
        );
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    it('relays the archive with its name and the number of missing documents', async () => {
        const response = await POST(request('org:ever'));

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('http://api.example/knowledge/documents/export');
        expect(init.method).toBe('POST');
        expect(init.body).toBe(BODY);
        expect(new Headers(init.headers).get(API_SCOPE_HEADER)).toBe('ever');
        expect(response.headers.get('content-type')).toBe('application/zip');
        expect(response.headers.get('content-disposition')).toContain('Playbooks.zip');
        expect(response.headers.get('x-export-missing')).toBe('1');
        expect(await response.text()).toBe('PK');
    });

    it('never calls the API when the workspace is missing', async () => {
        const response = await POST(request());

        expect(response.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
