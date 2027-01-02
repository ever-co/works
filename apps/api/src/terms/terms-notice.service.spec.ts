jest.mock('./terms-acceptance.service', () => ({
    TermsAcceptanceService: jest.fn(),
}));

import { Logger } from '@nestjs/common';
import type { AcceptanceRecord, RequiredDocument } from 'terms-acceptance';
import type { TermsNoticeKey } from '@ever-works/agent/database';
import { TermsNoticeService } from './terms-notice.service';

const MARIE = 'marie';
const NOW = '2027-01-10T09:00:00.000Z';
const CHANGES_URL = 'https://example.com/terms/what-changes';

const TERMS: RequiredDocument = {
    documentId: 'tos:ever-works',
    version: '1.2.0',
    sha256: 'a'.repeat(64),
    locale: 'en',
    url: '/tos',
};
const PRIVACY: RequiredDocument = {
    documentId: 'privacy:ever-works',
    version: '1.0.0',
    sha256: 'b'.repeat(64),
    locale: 'en',
};

const GERMAN_TERMS: RequiredDocument = { ...TERMS, sha256: 'd'.repeat(64), locale: 'de' };

const acceptanceOf = (version: string, documentId = TERMS.documentId) =>
    ({ documentId, version, sha256: 'c'.repeat(64) }) as AcceptanceRecord;

const ANNOUNCEMENT = {
    TERMS_UPDATE_NOTICE_VERSION: TERMS.version,
    TERMS_UPDATE_NOTICE_DATE: '2027-01-01',
    TERMS_UPDATE_NOTICE_URL: CHANGES_URL,
};

describe('TermsNoticeService', () => {
    const environment = process.env;
    let person: { createdAt: Date; isAnonymous: boolean } | null;
    let accepted: AcceptanceRecord[];
    let seen: Map<string, Date>;
    let germanTerms: RequiredDocument;
    let service: TermsNoticeService;

    const keyOf = ({ userId, documentId, version }: TermsNoticeKey) =>
        [userId, documentId, version].join('|');

    beforeEach(() => {
        jest.useFakeTimers({ now: new Date(NOW) });
        process.env = { ...environment, ...ANNOUNCEMENT };
        person = { createdAt: new Date('2026-10-01T10:00:00.000Z'), isAnonymous: false };
        accepted = [];
        seen = new Map();
        germanTerms = GERMAN_TERMS;
        const termsAcceptance = {
            getRequiredDocuments: (locale?: string) => {
                const terms = locale === 'de' ? germanTerms : TERMS;
                return [terms, PRIVACY];
            },
            history: () => Promise.resolve(accepted),
        };
        const users = { findById: () => Promise.resolve(person) };
        const seenNotices = {
            firstSeenAt: (key: TermsNoticeKey) => Promise.resolve(seen.get(keyOf(key)) ?? null),
            markSeen: (key: TermsNoticeKey, seenAt: Date) => {
                const first = seen.get(keyOf(key)) ?? seenAt;
                seen.set(keyOf(key), first);
                return Promise.resolve(first);
            },
        };
        service = new TermsNoticeService(
            termsAcceptance as never,
            users as never,
            seenNotices as never,
        );
    });

    afterEach(() => {
        process.env = environment;
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    describe('who is told', () => {
        it('tells a person whose account is older than the new Terms', async () => {
            await expect(service.pendingFor(MARIE)).resolves.toEqual([
                {
                    ...TERMS,
                    changesUrl: CHANGES_URL,
                    firstSeenAt: null,
                    appliesFrom: '2027-02-10',
                },
            ]);
        });

        it('tells nobody on an installation that announces nothing', async () => {
            process.env = environment;

            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);
        });

        it('tells nobody before the day the new Terms are published', async () => {
            process.env.TERMS_UPDATE_NOTICE_DATE = '2027-01-11';
            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);

            jest.setSystemTime(new Date('2027-01-11T00:00:00.000Z'));
            await expect(service.pendingFor(MARIE)).resolves.toHaveLength(1);
        });

        it('tells nobody about a version this build does not publish', async () => {
            process.env.TERMS_UPDATE_NOTICE_VERSION = '1.3.0';

            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);
        });

        it('tells people in their language, or in English while that translation is behind', async () => {
            await expect(service.pendingFor(MARIE, 'de')).resolves.toMatchObject([GERMAN_TERMS]);

            germanTerms = { ...GERMAN_TERMS, version: '1.1.0' };
            await expect(service.pendingFor(MARIE, 'de')).resolves.toMatchObject([TERMS]);
        });

        it('stops once the person accepted this version', async () => {
            accepted = [acceptanceOf('1.1.0'), acceptanceOf('1.2.0')];

            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);
        });

        it('is not satisfied by another document', async () => {
            accepted = [acceptanceOf('1.2.0', PRIVACY.documentId)];

            await expect(service.pendingFor(MARIE)).resolves.toHaveLength(1);
        });

        it('leaves out an account opened under the new Terms', async () => {
            person = { createdAt: new Date('2027-01-05T10:00:00.000Z'), isAnonymous: false };

            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);
        });

        it('tells a person who signed up on the day, but under the earlier version', async () => {
            person = { createdAt: new Date('2027-01-01T08:00:00.000Z'), isAnonymous: false };
            accepted = [acceptanceOf('1.1.0')];

            await expect(service.pendingFor(MARIE)).resolves.toHaveLength(1);
        });

        it('leaves out a temporary account, which accepts the Terms when it is saved', async () => {
            person = { createdAt: new Date('2026-10-01T10:00:00.000Z'), isAnonymous: true };

            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);
        });
    });

    describe('the 30 days', () => {
        it('run from the first time the notice was seen', async () => {
            const first = await service.markSeen(MARIE, TERMS);
            expect(first).toEqual({ firstSeenAt: NOW, appliesFrom: '2027-02-10' });

            jest.setSystemTime(new Date('2027-01-25T09:00:00.000Z'));
            await expect(service.markSeen(MARIE, TERMS)).resolves.toEqual(first);
            const [notice] = await service.pendingFor(MARIE);
            expect(notice).toMatchObject(first);
        });

        it('end the notice: the new Terms apply then', async () => {
            await service.markSeen(MARIE, TERMS);

            jest.setSystemTime(new Date('2027-02-09T23:59:59.999Z'));
            await expect(service.pendingFor(MARIE)).resolves.toMatchObject([
                { appliesFrom: '2027-02-10' },
            ]);
            jest.setSystemTime(new Date('2027-02-10T00:00:00.000Z'));
            await expect(service.pendingFor(MARIE)).resolves.toEqual([]);
        });

        it('do not start by reading the notice', async () => {
            await service.pendingFor(MARIE);

            expect(seen.size).toBe(0);
        });

        it('do not start while nothing is announced', async () => {
            process.env = environment;

            await expect(service.markSeen(MARIE, TERMS)).resolves.toEqual({
                firstSeenAt: null,
                appliesFrom: null,
            });
            expect(seen.size).toBe(0);
        });

        it.each([
            ['another version', { ...TERMS, version: '1.1.0' }],
            ['another document', PRIVACY],
        ])('do not start for %s', async (_label, shown) => {
            await expect(service.markSeen(MARIE, shown)).rejects.toThrow('There is no notice');
            expect(seen.size).toBe(0);
        });
    });

    describe('at start', () => {
        const warningsAtStart = () => {
            const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
            service.onModuleInit();
            return warn.mock.calls.flat();
        };

        it('says nothing when the notice is off or set correctly', () => {
            expect(warningsAtStart()).toEqual([]);
            process.env = environment;
            expect(warningsAtStart()).toEqual([]);
        });

        it('names the setting that keeps the notice off', () => {
            delete process.env.TERMS_UPDATE_NOTICE_URL;

            expect(warningsAtStart()).toEqual([expect.stringContaining('TERMS_UPDATE_NOTICE_URL')]);
        });

        it('names a version this build does not publish', () => {
            process.env.TERMS_UPDATE_NOTICE_VERSION = '1.3.0';

            expect(warningsAtStart()).toEqual([expect.stringContaining('tos:ever-works@1.3.0')]);
        });
    });
});
