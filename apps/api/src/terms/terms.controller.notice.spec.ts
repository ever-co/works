jest.mock('./terms-acceptance.service', () => ({
    TermsAcceptanceService: class TermsAcceptanceService {},
}));

import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import { SessionOnlyGuard } from '../auth/guards/session-only.guard';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { AcceptTermsDto } from './dto/terms-notice.dto';
import { TermsController } from './terms.controller';

const MARIE = { userId: 'marie' } as AuthenticatedUser;
const CLAIM = {
    documentId: 'tos:ever-works',
    version: '1.2.0',
    sha256: 'a'.repeat(64),
    locale: 'en',
};
const RECORD = {
    ...CLAIM,
    id: 'ta_1',
    acceptedAt: '2027-01-10T09:00:00.000Z',
    ipHash: 'hash',
    userAgent: 'browser',
    fingerprint: 'f'.repeat(64),
};

describe('TermsController: new Terms for an existing account', () => {
    const termsAcceptance = { assertClaimsArePublished: jest.fn(), record: jest.fn() };
    const notice = { pendingFor: jest.fn(), markSeen: jest.fn() };
    const controller = new TermsController(termsAcceptance as never, notice as never);

    beforeEach(() => {
        jest.resetAllMocks();
        termsAcceptance.record.mockResolvedValue([RECORD]);
    });

    it.each(['getPending', 'markSeen', 'accept'] as const)(
        '%s needs the person’s own session',
        (method) => {
            const handler = TermsController.prototype[method];

            expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(SessionOnlyGuard);
            expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
        },
    );

    it('reads and marks the notice for the person of the session', async () => {
        await controller.getPending(MARIE, 'de');
        await controller.markSeen(MARIE, CLAIM);

        expect(notice.pendingFor).toHaveBeenCalledWith('marie', 'de');
        expect(notice.markSeen).toHaveBeenCalledWith('marie', CLAIM);
    });

    it('records the acceptance for the person of the session and answers only what is on file', async () => {
        const answer = await controller.accept(MARIE, { terms: [CLAIM] }, '203.0.113.7', 'browser');

        expect(termsAcceptance.record).toHaveBeenCalledWith('marie', [CLAIM], {
            method: 'api',
            ip: '203.0.113.7',
            userAgent: 'browser',
        });
        expect(answer).toEqual([
            {
                documentId: CLAIM.documentId,
                version: CLAIM.version,
                acceptedAt: RECORD.acceptedAt,
            },
        ]);
    });

    it('records nothing for a text that was never published', async () => {
        termsAcceptance.assertClaimsArePublished.mockImplementation(() => {
            throw new BadRequestException('never published');
        });

        await expect(controller.accept(MARIE, { terms: [CLAIM] })).rejects.toThrow(
            'never published',
        );
        expect(termsAcceptance.record).not.toHaveBeenCalled();
    });

    it.each([
        ['no list', {}],
        ['an empty list', { terms: [] }],
        ['too many documents', { terms: Array.from({ length: 21 }, () => CLAIM) }],
        ['a digest that is none', { terms: [{ ...CLAIM, sha256: 'x' }] }],
    ])('refuses a body with %s', async (_label, body) => {
        const errors = await validate(plainToInstance(AcceptTermsDto, body));

        expect(errors).not.toHaveLength(0);
    });
});
