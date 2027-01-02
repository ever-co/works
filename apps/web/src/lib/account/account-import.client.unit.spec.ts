import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserApiFetch = vi.fn();
vi.mock('@/lib/api/browser-api', () => ({
    browserApiFetch: (...args: unknown[]) => browserApiFetch(...args),
}));

import { applyAccountImport } from './account-import.client';

const payload = {
    version: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    data: { works: [] },
} as never;

function htmlPage(status: number) {
    return new Response('<html><body>Gateway</body></html>', {
        status,
        headers: { 'Content-Type': 'text/html' },
    });
}

describe('applyAccountImport', () => {
    beforeEach(() => {
        browserApiFetch.mockReset();
    });

    it('passes the answer of the import on as it is', async () => {
        const answer = { success: false, data: null, error: 'Invalid import payload shape' };
        browserApiFetch.mockResolvedValue(Response.json(answer, { status: 400 }));

        expect(await applyAccountImport(payload, [])).toEqual(answer);
    });

    it('marks a lost connection and a gateway page as no answer', async () => {
        browserApiFetch.mockRejectedValue(new TypeError('Failed to fetch'));
        expect(await applyAccountImport(payload, [])).toEqual({
            success: false,
            data: null,
            error: 'Failed to fetch',
            unanswered: true,
        });

        browserApiFetch.mockResolvedValue(htmlPage(504));
        expect(await applyAccountImport(payload, [])).toEqual({
            success: false,
            data: null,
            error: 'HTTP 504',
            unanswered: true,
        });
    });

    it("marks the CDN's page for a server that gave up or broke off as no answer", async () => {
        for (const status of [520, 524]) {
            browserApiFetch.mockResolvedValue(htmlPage(status));

            expect(await applyAccountImport(payload, [])).toEqual({
                success: false,
                data: null,
                error: `HTTP ${status}`,
                unanswered: true,
            });
        }
    });

    it('keeps a page that refused the request as a plain failure', async () => {
        browserApiFetch.mockResolvedValue(htmlPage(413));

        expect(await applyAccountImport(payload, [])).toEqual({
            success: false,
            data: null,
            error: 'HTTP 413',
        });
    });
});
