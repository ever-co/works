import { afterEach, describe, expect, it, vi } from 'vitest';
import { isProjectWorksEnabled } from './project-works';

function answer(response: unknown) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => response),
    );
}

describe('isProjectWorksEnabled', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('is on when the API says so', async () => {
        answer({ ok: true, json: async () => ({ features: { projectWorksEnabled: true } }) });
        await expect(isProjectWorksEnabled()).resolves.toBe(true);
    });

    it.each([
        ['off', { ok: true, json: async () => ({ features: { projectWorksEnabled: false } }) }],
        ['an API without the switch', { ok: true, json: async () => ({ features: {} }) }],
        [
            'a text instead of a yes',
            { ok: true, json: async () => ({ features: { projectWorksEnabled: 'true' } }) },
        ],
        ['an empty answer', { ok: true, json: async () => null }],
        [
            'a refusal',
            { ok: false, json: async () => ({ features: { projectWorksEnabled: true } }) },
        ],
    ])('is off for %s', async (_name, response) => {
        answer(response);
        await expect(isProjectWorksEnabled()).resolves.toBe(false);
    });

    it('is off when the API cannot be reached', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                throw new Error('ECONNREFUSED');
            }),
        );
        await expect(isProjectWorksEnabled()).resolves.toBe(false);
    });
});
