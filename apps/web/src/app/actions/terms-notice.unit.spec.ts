import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ markSeen: vi.fn(), accept: vi.fn() }));
vi.mock('@/lib/api/terms', () => ({ termsAPI: api }));

import { acceptTerms, markTermsNoticeSeen } from './terms-notice';

const CLAIM = {
    documentId: 'tos:ever-works',
    version: '1.2.0',
    sha256: 'a'.repeat(64),
    locale: 'en',
};
const NOTICE = { ...CLAIM, appliesFrom: '2027-02-09', url: '/tos' };

describe('the actions of the notice about new Terms', () => {
    beforeEach(() => {
        api.accept.mockReset().mockResolvedValue(undefined);
        api.markSeen.mockReset().mockResolvedValue(undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => vi.restoreAllMocks());

    it('send the API only the fields of the claim, which refuses any other', async () => {
        await expect(acceptTerms(NOTICE)).resolves.toEqual({ success: true });
        await markTermsNoticeSeen(NOTICE);

        expect(api.accept).toHaveBeenCalledWith(CLAIM);
        expect(api.markSeen).toHaveBeenCalledWith({
            documentId: CLAIM.documentId,
            version: CLAIM.version,
        });
    });

    it('say that an acceptance was not recorded', async () => {
        api.accept.mockRejectedValue(new Error('503'));

        await expect(acceptTerms(CLAIM)).resolves.toEqual({ success: false });
    });

    it('stay quiet when the first showing could not be reported', async () => {
        api.markSeen.mockRejectedValue(new Error('503'));

        await expect(markTermsNoticeSeen(CLAIM)).resolves.toBeUndefined();
    });
});
