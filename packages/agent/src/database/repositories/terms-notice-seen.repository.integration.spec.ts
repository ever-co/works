import { DataSource, type Repository } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';
import { TermsNoticeSeen } from '../../entities/terms-notice-seen.entity';
import { TermsNoticeSeenRepository } from './terms-notice-seen.repository';

const MARIE = '11111111-1111-4111-8111-111111111111';
const TOMAS = '22222222-2222-4222-8222-222222222222';
const TERMS = { documentId: 'tos:ever-works', version: '1.2.0' };
const MONDAY = new Date('2027-01-04T09:00:00.000Z');
const FRIDAY = new Date('2027-01-08T17:30:00.000Z');

describe('TermsNoticeSeenRepository', () => {
    let dataSource: DataSource;
    let rows: Repository<TermsNoticeSeen>;
    let repository: TermsNoticeSeenRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        rows = dataSource.getRepository(TermsNoticeSeen);
        repository = new TermsNoticeSeenRepository(rows);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await rows.clear();
    });

    it('has no date for a person who never saw the notice', async () => {
        await expect(repository.firstSeenAt({ userId: MARIE, ...TERMS })).resolves.toBeNull();
    });

    it('keeps the first date, however often the notice is shown again', async () => {
        await expect(repository.markSeen({ userId: MARIE, ...TERMS }, MONDAY)).resolves.toEqual(
            MONDAY,
        );
        await expect(repository.markSeen({ userId: MARIE, ...TERMS }, FRIDAY)).resolves.toEqual(
            MONDAY,
        );
        await expect(repository.firstSeenAt({ userId: MARIE, ...TERMS })).resolves.toEqual(MONDAY);
        await expect(rows.count()).resolves.toBe(1);
    });

    it('writes one row when two tabs report at the same time', async () => {
        const key = { userId: MARIE, ...TERMS };
        const [first, second] = await Promise.all([
            repository.markSeen(key, MONDAY),
            repository.markSeen(key, FRIDAY),
        ]);

        expect(first).toEqual(second);
        await expect(rows.count()).resolves.toBe(1);
    });

    it('counts per person and per version', async () => {
        await repository.markSeen({ userId: MARIE, ...TERMS }, MONDAY);

        await expect(repository.firstSeenAt({ userId: TOMAS, ...TERMS })).resolves.toBeNull();
        await expect(
            repository.firstSeenAt({ userId: MARIE, ...TERMS, version: '1.3.0' }),
        ).resolves.toBeNull();
    });
});
