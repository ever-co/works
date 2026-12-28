import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { API_SCOPE_HEADER, BROWSER_WORKSPACE_SCOPE_HEADER } from '@/lib/workspace-scope';

vi.mock('@/lib/auth/cookies', () => ({
    getAuthAccessCookie: vi.fn(async () => 'fake-jwt'),
}));

vi.mock('@/lib/constants', () => ({
    API_URL: 'http://api.example',
}));

import { DELETE as unpin, POST as pin } from './documents/[docId]/pin/route';
import { POST as markRead } from './documents/[docId]/read/route';
import { POST as markUnread } from './documents/[docId]/unread/route';
import { POST as markFolderRead } from './read-all/route';
import { POST as undoFolderRead } from './read-all/undo/route';

const ctx = { params: Promise.resolve({ docId: 'doc-1' }) };

function request(method: string, body?: unknown, selector: string | null = 'org:ever') {
    const headers = new Headers({ 'content-type': 'application/json' });
    if (selector) headers.set(BROWSER_WORKSPACE_SCOPE_HEADER, selector);
    return new NextRequest('http://web.example/api/knowledge', {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

describe('knowledge library read state routes', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchMock = vi.fn(async () => Response.json({ documentId: 'doc-1', readState: 'read' }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    const undo = { entries: [{ documentId: 'doc-1', markedRevision: 2, previousRevision: null }] };

    it.each([
        [
            'documents/doc-1/read',
            'POST',
            () => markRead(request('POST', { revision: 2 }), ctx),
            { revision: 2 },
        ],
        ['documents/doc-1/unread', 'POST', () => markUnread(request('POST'), ctx), undefined],
        ['documents/doc-1/pin', 'POST', () => pin(request('POST'), ctx), undefined],
        ['documents/doc-1/pin', 'DELETE', () => unpin(request('DELETE'), ctx), undefined],
        [
            'read-all',
            'POST',
            () => markFolderRead(request('POST', { folderId: 'unfiled' })),
            { folderId: 'unfiled' },
        ],
        ['read-all/undo', 'POST', () => undoFolderRead(request('POST', undo)), undo],
    ] as const)(
        'relays %s (%s) with the workspace and the session',
        async (path, method, call, body) => {
            const response = await call();

            expect(response.status).toBe(200);
            const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect(url).toBe(`http://api.example/knowledge/${path}`);
            expect(init.method).toBe(method);
            expect(init.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(
                body,
            );
            const headers = new Headers(init.headers);
            expect(headers.get(API_SCOPE_HEADER)).toBe('ever');
            expect(headers.get('Authorization')).toBe('Bearer fake-jwt');
        },
    );

    it('passes the refusal of a pin over the limit on, code included', async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json({ status: 'error', code: 'PinLimitReached' }, { status: 422 }),
        );

        const response = await pin(request('POST'), ctx);

        expect(response.status).toBe(422);
        await expect(response.json()).resolves.toMatchObject({ code: 'PinLimitReached' });
    });

    it('never calls the API when the workspace is missing', async () => {
        const response = await markFolderRead(request('POST', {}, null));

        expect(response.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
