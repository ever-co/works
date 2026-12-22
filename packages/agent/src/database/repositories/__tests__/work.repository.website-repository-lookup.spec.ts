import { DataSource } from 'typeorm';
import { User } from '../../../entities/user.entity';
import { Work } from '../../../entities/work.entity';
import { ENTITIES } from '../../_entities-inventory';
import { WorkRepository } from '../work.repository';

/**
 * Website repository ownership — `WorkRepository.findOtherWorksResolvingToRepository`, against a
 * real in-memory better-sqlite3 database. A website repository is usually NOT recorded anywhere:
 * the Work resolves it from its slug (`<slug>-website` under its owner). So the lookup must find
 * another Work that only DERIVES the same name — two managed Works of two accounts with the same
 * slug, in the one platform org — as well as one that records it. The SQL narrows, the entity
 * resolves; only a real driver shows the two halves agree.
 *
 * Every uuid below is synthetic; no host or address appears.
 */

const WORK_A = '11111111-1111-4111-8111-111111111111';
const WORK_B = '22222222-2222-4222-8222-222222222222';
const WORK_C = '33333333-3333-4333-8333-333333333333';
const WORK_D = '44444444-4444-4444-8444-444444444444';
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORG = 'ever-works-cloud';

describe('WorkRepository.findOtherWorksResolvingToRepository', () => {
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
            users.create({ id: USER_A, username: 'alice', slug: 'alice', email: null }),
            users.create({ id: USER_B, username: 'bob', slug: 'bob', email: null }),
        ]);
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.query('DELETE FROM "works"');
    });

    interface SeedOptions {
        userId?: string;
        slug?: string;
        kind?: string;
        /** The `works.owner` column; `null` leaves it empty (the account username is the owner). */
        owner?: string | null;
        website?: string;
        websiteRepositoryFullName?: string | null;
        noSource?: boolean;
    }

    async function seed(id: string, options: SeedOptions = {}): Promise<void> {
        const relatedRepositories: Record<string, unknown> = {
            data: { owner: ORG, repo: `data-${id.slice(0, 4)}` },
        };
        if (options.website) {
            const [owner, repo] = options.website.split('/');
            relatedRepositories.website = { owner, repo };
        }
        const rows = dataSource.getRepository(Work);
        await rows.save(
            rows.create({
                id,
                name: `Work ${id.slice(0, 4)}`,
                slug: options.slug ?? 'tools',
                description: '',
                userId: options.userId ?? USER_A,
                kind: (options.kind ?? 'directory') as Work['kind'],
                owner: options.owner === null ? null : (options.owner ?? ORG),
                websiteRepositoryFullName: options.websiteRepositoryFullName ?? null,
                sourceRepository: options.noSource
                    ? null
                    : {
                          url: `https://github.com/${ORG}/data-${id.slice(0, 4)}`,
                          owner: ORG,
                          repo: `data-${id.slice(0, 4)}`,
                          type: 'data_repo',
                          importedAt: new Date('2026-03-01T00:00:00.000Z'),
                          relatedRepositories,
                      },
            } as Partial<Work>),
        );
    }

    it('finds another account’s Work that only DERIVES the same <slug>-website in the shared org', async () => {
        await seed(WORK_A, { slug: 'tools' });
        await seed(WORK_B, { slug: 'tools', userId: USER_B });

        await expect(
            works.findOtherWorksResolvingToRepository(ORG, 'tools-website', WORK_A),
        ).resolves.toEqual([WORK_B]);
    });

    it('answers nothing when only the Work itself names it', async () => {
        await seed(WORK_A, { slug: 'tools' });
        await seed(WORK_B, { slug: 'other', userId: USER_B });

        await expect(
            works.findOtherWorksResolvingToRepository(ORG, 'tools-website', WORK_A),
        ).resolves.toEqual([]);
    });

    it('finds a recorded website role and a recorded website repository, case-insensitively', async () => {
        await seed(WORK_A, { slug: 'tools' });
        await seed(WORK_B, {
            slug: 'b',
            userId: USER_B,
            website: `Ever-Works-Cloud/TOOLS-website`,
        });
        await seed(WORK_C, {
            slug: 'c',
            owner: 'someone-else',
            websiteRepositoryFullName: `${ORG}/Tools-Website`,
        });

        const found = await works.findOtherWorksResolvingToRepository(
            'EVER-works-cloud',
            'tools-website',
            WORK_A,
        );

        expect([...found].sort()).toEqual([WORK_B, WORK_C]);
    });

    it('resolves the owner of a Work with no owner column through its account username', async () => {
        // `Work.getRepoOwner`: recorded role owner, else `works.owner`, else `user.username`.
        // WORK_B (alice's account) and WORK_C (bob's) record no owner at all.
        await seed(WORK_A, { slug: 'tools', owner: 'alice', userId: USER_A });
        await seed(WORK_B, { slug: 'tools', owner: null, noSource: true, userId: USER_A });
        await seed(WORK_C, { slug: 'tools', owner: null, noSource: true, userId: USER_B });

        await expect(
            works.findOtherWorksResolvingToRepository('alice', 'tools-website', WORK_A),
        ).resolves.toEqual([WORK_B]);
        await expect(
            works.findOtherWorksResolvingToRepository('bob', 'tools-website', WORK_A),
        ).resolves.toEqual([WORK_C]);
    });

    it('ignores a derived name for a role the kind never provisions (a Company Work has no website)', async () => {
        await seed(WORK_A, { slug: 'tools' });
        await seed(WORK_B, { slug: 'tools', userId: USER_B, kind: 'company' });

        await expect(
            works.findOtherWorksResolvingToRepository(ORG, 'tools-website', WORK_A),
        ).resolves.toEqual([]);
    });

    it('does not take a longer name containing the repository for a match', async () => {
        await seed(WORK_A, { slug: 'tools' });
        await seed(WORK_B, { slug: 'b', website: `${ORG}/my-tools-website` });
        await seed(WORK_C, { slug: 'my-tools', userId: USER_B });

        await expect(
            works.findOtherWorksResolvingToRepository(ORG, 'tools-website', WORK_A),
        ).resolves.toEqual([]);
    });

    it('answers [] for a blank owner or repository', async () => {
        await seed(WORK_B, { slug: 'tools' });

        await expect(
            works.findOtherWorksResolvingToRepository('', 'tools-website', WORK_D),
        ).resolves.toEqual([]);
        await expect(works.findOtherWorksResolvingToRepository(ORG, '', WORK_D)).resolves.toEqual(
            [],
        );
    });
});
