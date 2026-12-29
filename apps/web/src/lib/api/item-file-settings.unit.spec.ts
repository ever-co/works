import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/cookies', () => ({ getAuthAccessCookie: async () => 'token-1' }));
vi.mock('@/lib/constants', () => ({ API_URL: 'http://api.test/api' }));

import { GET as exportSettings } from '@/app/api/works/[id]/export-items/settings/route';
import { GET as importSettings } from '@/app/api/works/[id]/import-items/settings/route';

const context = { params: Promise.resolve({ id: 'work-1' }) };
const answer = (status: number, body: unknown) => async () => Response.json(body, { status });
const noAnswer = async () => {
    throw new TypeError('fetch failed');
};

async function read(route: typeof exportSettings): Promise<unknown> {
    const response = await route({} as never, context);
    return response.json();
}

/** `false` hides the button. Only a switch that is really off may do that. */
describe('is the export or import of items switched on', () => {
    const fetchMock = vi.fn();

    beforeEach(() => vi.stubGlobal('fetch', fetchMock));
    afterEach(() => {
        vi.unstubAllGlobals();
        fetchMock.mockReset();
    });

    it.each([
        ['the API fails', answer(500, { message: 'Internal server error' })],
        ['the API does not answer', noAnswer],
        ['the API could not read it', answer(200, { export_enabled: false, unavailable: true })],
    ])('is not known when %s', async (_case, reply) => {
        fetchMock.mockImplementation(reply);

        expect(await read(exportSettings)).toEqual({ export_enabled: false, unavailable: true });
        expect(await read(importSettings)).toEqual({
            import_enabled: false,
            import_max_rows: 500,
            unavailable: true,
        });
    });

    it.each([
        ['it is off', answer(200, { export_enabled: false })],
        ['the person may not ask', answer(403, { message: 'Forbidden' })],
    ])('is a plain no when %s', async (_case, reply) => {
        fetchMock.mockImplementation(reply);

        expect(await read(exportSettings)).toEqual({ export_enabled: false });
    });

    it('passes the switch and the number of rows on', async () => {
        fetchMock.mockImplementation(answer(200, { import_enabled: true, import_max_rows: 1200 }));

        expect(await read(importSettings)).toEqual({ import_enabled: true, import_max_rows: 1200 });
    });
});
