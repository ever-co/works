import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ markSeen: vi.fn(), accept: vi.fn() }));
vi.mock('@/lib/api/terms', () => ({ termsAPI: api }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ refresh }));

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
        refresh.mockReset();
        api.accept.mockReset().mockResolvedValue(undefined);
        api.markSeen.mockReset().mockResolvedValue({ appliesFrom: '2027-02-12' });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => vi.restoreAllMocks());

    it('send the API only the fields of the claim, which refuses any other', async () => {
        await expect(acceptTerms(NOTICE)).resolves.toEqual({ success: true });
        await expect(markTermsNoticeSeen(NOTICE)).resolves.toBe('2027-02-12');

        expect(api.accept).toHaveBeenCalledWith(CLAIM);
        expect(api.markSeen).toHaveBeenCalledWith({
            documentId: CLAIM.documentId,
            version: CLAIM.version,
        });
    });

    it('take the accepted notice out of the pages the browser keeps', async () => {
        await acceptTerms(CLAIM);

        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('say that an acceptance was not recorded, and keep the page as it is', async () => {
        api.accept.mockRejectedValue(new Error('503'));

        await expect(acceptTerms(CLAIM)).resolves.toEqual({ success: false });
        expect(refresh).not.toHaveBeenCalled();
    });

    it('stay quiet when the first showing could not be reported', async () => {
        api.markSeen.mockRejectedValue(new Error('503'));

        await expect(markTermsNoticeSeen(CLAIM)).resolves.toBeNull();
    });
});
