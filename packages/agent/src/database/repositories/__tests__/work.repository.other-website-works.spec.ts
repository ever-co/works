import { DataSource } from 'typeorm';
import { User } from '../../../entities/user.entity';
import { Work } from '../../../entities/work.entity';
import { ENTITIES } from '../../_entities-inventory';
import { WorkRepository } from '../work.repository';

/**
 * `WorkRepository.findOtherWebsiteWorks` against a real in-memory better-sqlite3 database: the
 * other Works whose WEBSITE a repository is, with their account and the GitHub id they recorded
 * for it. A Work that only reads the repository as its source, or keeps it as its data, is not
 * one of them.
 *
 * Every uuid below is synthetic.
 */

const THIS_WORK = '11111111-1111-4111-8111-111111111111';
const WORK_B = '22222222-2222-4222-8222-222222222222';
const WORK_C = '33333333-3333-4333-8333-333333333333';
const USER_MARA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_KENJI = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OWNER = 'mara-lind';

describe('WorkRepository.findOtherWebsiteWorks', () => {
    let dataSource: DataSource;
    let works: WorkRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        works = new WorkRepository(dataSource.getRepository(Work));
        const users = dataSource.getRepository(User);
        await users.save([
            users.create({ id: USER_MARA, username: 'mara-lind', slug: 'mara-lind', email: null }),
            users.create({ id: USER_KENJI, username: 'kenji', slug: 'kenji', email: null }),
        ]);
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.query('DELETE FROM "works"');
    });

    async function seed(id: string, fields: Partial<Work>): Promise<void> {
        const rows = dataSource.getRepository(Work);
        await rows.save(
            rows.create({
                id,
                name: `Work ${id.slice(0, 4)}`,
                slug: `work-${id.slice(0, 4)}`,
                description: '',
                userId: USER_MARA,
                kind: 'directory',
                owner: OWNER,
                ...fields,
            } as Partial<Work>),
        );
    }

    function sourceNaming(role: 'data' | 'website' | null) {
        const repository = { owner: OWNER, repo: 'bakery-website' };
        const relatedRepositories: Record<string, unknown> = {};
        if (role) {
            relatedRepositories[role] = repository;
        }
        return {
            url: `https://github.com/${OWNER}/bakery-website`,
            ...repository,
            type: 'data_repo',
            importedAt: new Date('2026-11-01T00:00:00.000Z'),
            relatedRepositories,
        } as Work['sourceRepository'];
    }

    it('finds a Work whose website name comes from its slug, and one that recorded making it', async () => {
        await seed(THIS_WORK, { slug: 'bakery' });
        await seed(WORK_B, { slug: 'bakery', userId: USER_KENJI });
        await seed(WORK_C, {
            websiteRepositoryFullName: `${OWNER}/Bakery-Website`,
            websiteRepositoryId: '5003',
        });

        const found = await works.findOtherWebsiteWorks(OWNER, 'bakery-website', THIS_WORK);

        expect(found).toEqual(
            expect.arrayContaining([
                { id: WORK_B, userId: USER_KENJI, recordedId: null },
                { id: WORK_C, userId: USER_MARA, recordedId: '5003' },
            ]),
        );
        expect(found).toHaveLength(2);
    });

    it('finds a Work whose recorded website role it is', async () => {
        await seed(WORK_B, { sourceRepository: sourceNaming('website') });

        await expect(
            works.findOtherWebsiteWorks(OWNER, 'bakery-website', THIS_WORK),
        ).resolves.toEqual([{ id: WORK_B, userId: USER_MARA, recordedId: null }]);
    });

    it('leaves out a Work that only reads the repository as its source or keeps it as its data', async () => {
        await seed(WORK_B, { sourceRepository: sourceNaming(null) });
        await seed(WORK_C, { sourceRepository: sourceNaming('data') });

        await expect(
            works.findOtherWebsiteWorks(OWNER, 'bakery-website', THIS_WORK),
        ).resolves.toEqual([]);
        // The Work delete still keeps the repository for both of them.
        await expect(
            works.findOtherWorksResolvingToRepository(OWNER, 'bakery-website', THIS_WORK),
        ).resolves.toEqual(expect.arrayContaining([WORK_B, WORK_C]));
    });
});
