import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPublishedBoardReader } from './published-board-reader';

const TOKEN = 'tok-secret-123';

const answer = (status: number, body: unknown = {}) => Response.json(body, { status });

describe('the reader of a published board', () => {
    const fetchMock = vi.fn<typeof fetch>();

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        fetchMock.mockReset();
        vi.unstubAllGlobals();
    });

    it('presents the view session, and no cookie', async () => {
        fetchMock.mockResolvedValueOnce(answer(200, { workspaceName: 'Northwind Studio' }));
        const read = createPublishedBoardReader(TOKEN, 'session-1');

        expect(await read()).toMatchObject({ kind: 'ok' });
        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
            '/api/share/board',
            expect.objectContaining({
                credentials: 'omit',
                headers: { Authorization: 'Bearer session-1' },
            }),
        );
    });

    it('opens a new view session when the last one ended, with the token in a body only', async () => {
        fetchMock
            .mockResolvedValueOnce(answer(404))
            .mockResolvedValueOnce(answer(200, { viewSession: 'session-2' }))
            .mockResolvedValueOnce(answer(200, { workspaceName: 'Northwind Studio' }));
        const read = createPublishedBoardReader(TOKEN, 'session-1');

        expect(await read()).toMatchObject({ kind: 'ok' });
        const [, exchange, secondRead] = fetchMock.mock.calls;
        expect(exchange[1]?.body).toBe(JSON.stringify({ token: TOKEN }));
        expect(secondRead[1]?.headers).toEqual({ Authorization: 'Bearer session-2' });
        const addresses = fetchMock.mock.calls.map(([address]) => String(address)).join(' ');
        expect(addresses).not.toContain(TOKEN);
    });

    it('says the link is not active when the token opens nothing any more', async () => {
        fetchMock.mockResolvedValue(answer(404));
        const read = createPublishedBoardReader(TOKEN, 'session-1');

        expect(await read()).toEqual({ kind: 'notActive' });
    });

    it('tells a refusal and an outage apart from a withdrawn link', async () => {
        const read = createPublishedBoardReader(TOKEN, 'session-1');

        fetchMock.mockResolvedValueOnce(answer(429));
        expect(await read()).toEqual({ kind: 'throttled' });
        fetchMock.mockRejectedValueOnce(new TypeError('offline'));
        expect(await read()).toEqual({ kind: 'unavailable' });
    });
});
