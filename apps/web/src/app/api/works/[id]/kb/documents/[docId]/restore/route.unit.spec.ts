import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { getAuthAccessCookie } = vi.hoisted(() => ({ getAuthAccessCookie: vi.fn() }));
vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie }));
vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.example' }));

import { POST } from './route';

const WORK = '11111111-2222-4333-8444-555555555555';
const DOC = '22222222-2222-4333-8444-555555555555';
const BODY = JSON.stringify({ commitSha: 'a1b2c3d4' });

function restore(id = WORK, docId = DOC): Promise<Response> {
    const request = new NextRequest('http://web.example/restore', { method: 'POST', body: BODY });
    return POST(request, { params: Promise.resolve({ id, docId }) });
}

describe('POST /api/works/:id/kb/documents/:docId/restore', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        getAuthAccessCookie.mockResolvedValue('session-token');
        fetchMock.mockResolvedValue(Response.json({ id: DOC, body: 'The old text' }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it("hands the version to the API with the person's own session", async () => {
        const response = await restore();

        const [address, init] = fetchMock.mock.calls[0];
        expect(address).toBe(`http://api.example/works/${WORK}/kb/documents/${DOC}/restore`);
        expect(init.method).toBe('POST');
        expect(init.body).toBe(BODY);
        expect(init.headers.get('Authorization')).toBe('Bearer session-token');
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: DOC, body: 'The old text' });
    });

    it.each([
        [401, 'Unauthorized'],
        [403, 'Restoring KB history requires manager+ role'],
        [404, 'KB document not found'],
        [400, 'commitSha must be a hexadecimal Git SHA'],
        [503, 'restore-from-history is not configured'],
    ])(
        'gives the status %i and the reason of the API back to the page',
        async (status, message) => {
            fetchMock.mockResolvedValue(Response.json({ message }, { status }));

            const response = await restore();

            expect(response.status).toBe(status);
            expect(await response.json()).toEqual({ message });
        },
    );

    it('sends no session of its own for somebody who is signed out', async () => {
        getAuthAccessCookie.mockResolvedValue(undefined);

        await restore();

        const [, init] = fetchMock.mock.calls[0];
        expect(init.headers.has('Authorization')).toBe(false);
    });

    it('keeps a slash of an id inside its part of the address', async () => {
        await restore(WORK, 'a/../../users');

        const [address] = fetchMock.mock.calls[0];
        expect(address).toBe(
            `http://api.example/works/${WORK}/kb/documents/a%2F..%2F..%2Fusers/restore`,
        );
    });

    it.each(['.', '..'])('asks nothing when an id is %s', async (dots) => {
        const forDocument = await restore(WORK, dots);
        const forWork = await restore(dots, DOC);

        expect(forDocument.status).toBe(404);
        expect(forWork.status).toBe(404);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
