jest.mock('terms-acceptance/better-auth', () => ({ BetterAuthAcceptanceAdapter: jest.fn() }));

import { BadRequestException } from '@nestjs/common';
import { corpus } from './terms-acceptance.corpus';
import { TermsAcceptanceService, type TermsAcceptanceClaim } from './terms-acceptance.service';

describe('TermsAcceptanceService.assertClaimsAreRequired', () => {
    const service = new TermsAcceptanceService({} as never);
    const claimOf = (locale: string): TermsAcceptanceClaim => {
        const [{ documentId, version, sha256, locale: served }] =
            service.getRequiredDocuments(locale);
        return { documentId, version, sha256, locale: served };
    };

    it('takes the documents required now, as the API names them for a language', () => {
        expect(() =>
            service.assertClaimsAreRequired([claimOf('en'), claimOf('pt-BR')]),
        ).not.toThrow();
    });

    it('refuses the published document of another product', () => {
        const [required] = service.getRequiredDocuments('en');
        const other = corpus.documents.find(
            ({ document, product }) =>
                document === 'tos' && !required.documentId.endsWith(`:${product}`),
        );
        const claim = {
            documentId: `${other.document}:${other.product}`,
            version: other.version,
            sha256: other.sha256,
            locale: other.locale,
        };

        expect(() => service.assertClaimsArePublished([claim])).not.toThrow();
        expect(() => service.assertClaimsAreRequired([claim])).toThrow(BadRequestException);
    });

    it.each([
        ['an older version', { version: '0.0.1' }],
        ['another text', { sha256: 'f'.repeat(64) }],
        ['a language it was not served in', { locale: 'xx' }],
    ])('refuses %s', (_label, change) => {
        const claims = [claimOf('en'), { ...claimOf('en'), ...change }];

        expect(() => service.assertClaimsAreRequired(claims)).toThrow(BadRequestException);
    });
});
