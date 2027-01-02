import { beforeEach, describe, expect, it, vi } from 'vitest';

const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => incoming.headers }));
const serverFetch = vi.fn();
const serverMutation = vi.fn();
vi.mock('./server-api', () => ({
    serverFetch: (...args: unknown[]) => serverFetch(...args),
    serverMutation: (...args: unknown[]) => serverMutation(...args),
}));
vi.mock('./client-ip', () => ({
    clientIpHeaders: async () => ({ 'X-Forwarded-For': '203.0.113.7' }),
}));

import { termsAPI } from './terms';

const NOTICE = { documentId: 'tos:ever-works', version: '1.2.0', appliesFrom: '2027-02-09' };
const CLAIM = {
    documentId: 'tos:ever-works',
    version: '1.2.0',
    sha256: 'a'.repeat(64),
    locale: 'en',
};

describe('termsAPI', () => {
    beforeEach(() => {
        incoming.headers = new Headers({ 'user-agent': 'Browser/1.0' });
        serverFetch.mockReset();
        serverMutation.mockReset().mockResolvedValue(undefined);
    });

    it('reads the notice in the language of the page', async () => {
        serverFetch.mockResolvedValue([NOTICE]);

        await expect(termsAPI.pendingNotice('pt-BR')).resolves.toEqual(NOTICE);
        expect(serverFetch).toHaveBeenCalledWith('/terms/pending?locale=pt-BR');
    });

    it.each([
        ['nothing is announced', () => serverFetch.mockResolvedValue([])],
        ['the API does not answer', () => serverFetch.mockRejectedValue(new Error('503'))],
        ['the API is an older one', () => serverFetch.mockRejectedValue(new Error('404'))],
        ['the answer is empty', () => serverFetch.mockResolvedValue(undefined)],
    ])('has no notice, and never throws, when %s', async (_label, arrange) => {
        arrange();

        await expect(termsAPI.pendingNotice('en')).resolves.toBeNull();
    });

    it('accepts with the address and the browser of the visitor, not of the web server', async () => {
        await termsAPI.accept(CLAIM);

        expect(serverMutation).toHaveBeenCalledWith(
            expect.objectContaining({
                endpoint: '/terms/accept',
                method: 'POST',
                data: { terms: [CLAIM] },
                headers: { 'X-Forwarded-For': '203.0.113.7', 'User-Agent': 'Browser/1.0' },
            }),
        );
    });

    it('accepts for a visitor whose browser does not name itself', async () => {
        incoming.headers = new Headers();

        await termsAPI.accept(CLAIM);

        expect(serverMutation).toHaveBeenCalledWith(
            expect.objectContaining({ headers: { 'X-Forwarded-For': '203.0.113.7' } }),
        );
    });
});
