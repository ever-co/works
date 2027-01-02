import { evaluateAcceptance } from 'terms-acceptance';
import type { AcceptanceRecord } from 'terms-acceptance';
import { getRequiredTermsDocuments } from './terms-acceptance.corpus';

const SUBJECT = 'user-1';

function accepted(documentId: string, version: string): AcceptanceRecord {
    return {
        id: `${documentId}@${version}`,
        subjectId: SUBJECT,
        documentId,
        version,
        sha256: 'a'.repeat(64),
        acceptedAt: '2026-11-26T09:53:10.000Z',
        locale: 'en',
        ipHash: null,
        userAgent: null,
        method: 'signup-checkbox',
        fingerprint: 'b'.repeat(64),
    };
}

describe('Ever Works terms corpus', () => {
    const required = getRequiredTermsDocuments('en');

    it('asks a new account for the Terms and the Privacy Policy of 1 January 2027', () => {
        const versions = required.map((doc) => `${doc.documentId}@${doc.version}`);

        expect(versions.sort()).toEqual(['privacy:ever-works@1.1.0', 'tos:ever-works@1.6.0']);
    });

    it.each(['1.0.2', '1.1.0'])('does not block someone who accepted the Terms %s', (version) => {
        const records = [
            accepted('tos:ever-works', version),
            accepted('privacy:ever-works', '1.0.2'),
        ];

        const status = evaluateAcceptance(required, records);

        expect(status.blocking).toEqual([]);
        expect(status.satisfied).toBe(true);
    });
});
