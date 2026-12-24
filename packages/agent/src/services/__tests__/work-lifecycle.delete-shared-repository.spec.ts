jest.mock('@src/generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: class DataGeneratorService {},
}));
jest.mock('@src/generators/markdown-generator/markdown-generator.service', () => ({
    MarkdownGeneratorService: class MarkdownGeneratorService {},
}));
jest.mock('@src/generators/website-generator/website-generator.service', () => ({
    WebsiteGeneratorService: class WebsiteGeneratorService {},
}));
jest.mock('@src/generators/website-generator/website-update.service', () => ({
    WebsiteUpdateService: class WebsiteUpdateService {},
}));

import { DataSource } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { WorkRepository } from '../../database/repositories/work.repository';
import type { User } from '../../entities/user.entity';
import { Work, type RelatedRepositories } from '../../entities/work.entity';
import { WorkLifecycleService } from '../work-lifecycle.service';

/**
 * Two people's Works that name one repository on Ever Works Git storage, neither with the id of
 * it: deleting one Work must not take the repository from the other. Run against a real
 * in-memory database, because the lookup of the other Works is what protects them.
 */
const MARIE = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', username: 'marie' } as User;
const INES = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', username: 'ines' } as User;
const MARIES_WORK = '11111111-1111-4111-8111-111111111111';
const INES_WORK = '22222222-2222-4222-8222-222222222222';
const PLATFORM_ORG = 'bakery-cloud';
const REPOSITORY = { owner: PLATFORM_ORG, repo: 'marie-recipes' };
const IN_OTHER_CAPITALS = { owner: 'Bakery-Cloud', repo: 'Marie-Recipes' };
const ELSEWHERE = { owner: 'ines', repo: 'cakes' };

describe('WorkLifecycleService.deleteWork — one repository, the Works of two people', () => {
    const configuredOrg = process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG;
    let dataSource: DataSource;
    let works: WorkRepository;

    beforeAll(async () => {
        process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG = PLATFORM_ORG;
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        // The owning `users` rows are not what is under test.
        await dataSource.query('PRAGMA foreign_keys = OFF');
        works = new WorkRepository(dataSource.getRepository(Work));
    });

    afterAll(async () => {
        await dataSource.destroy();
        if (configuredOrg === undefined) {
            delete process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG;
        } else {
            process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG = configuredOrg;
        }
    });

    beforeEach(async () => {
        await dataSource.query('DELETE FROM "works"');
        await seed(MARIES_WORK, MARIE, REPOSITORY, { data: REPOSITORY, work: REPOSITORY });
    });

    async function seed(
        id: string,
        owner: User,
        source: { owner: string; repo: string },
        relatedRepositories: RelatedRepositories,
    ): Promise<void> {
        const rows = dataSource.getRepository(Work);
        const row = rows.create({
            id,
            name: `Work of ${owner.username}`,
            slug: `list-of-${owner.username}`,
            description: '',
            userId: owner.id,
            kind: 'directory',
            owner: source.owner,
            organization: true,
            gitProvider: 'github',
            storageProvider: 'ever-works-git',
            sourceRepository: {
                url: `https://github.com/${source.owner}/${source.repo}`,
                ...source,
                type: 'data_repo',
                importedAt: new Date('2026-09-01T00:00:00.000Z'),
                relatedRepositories,
            },
        } as Partial<Work>);
        await rows.save(row);
    }

    async function deleteMariesWork() {
        const work = await dataSource.getRepository(Work).findOneByOrFail({ id: MARIES_WORK });
        const removeRepository = jest.fn().mockResolvedValue(undefined);
        const generator = { removeRepository, cleanup: jest.fn().mockResolvedValue(undefined) };
        const gitFacade = {
            getRepositoryIdentity: jest.fn(async (owner: string, repo: string) => ({
                id: '4242',
                fullName: `${owner}/${repo}`,
            })),
        };
        const service = new WorkLifecycleService(
            works,
            {} as never,
            generator as never,
            generator as never,
            generator as never,
            {} as never,
            { ensureIsOwner: jest.fn().mockResolvedValue({ work }) } as never,
            {
                prepareWorkDeploymentTeardown: jest
                    .fn()
                    .mockResolvedValue({ status: 'skipped', reason: 'not_managed' }),
            } as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            { removeWorkSubdomain: jest.fn().mockResolvedValue(undefined) } as never,
            {} as never,
            { emit: jest.fn(), emitAsync: jest.fn() } as never,
            {} as never,
            gitFacade as never,
        );
        const result = await service.deleteWork(
            MARIES_WORK,
            {
                delete_data_repository: true,
                delete_markdown_repository: true,
                delete_website_repository: false,
            },
            MARIE,
        );
        return { result, removeRepository };
    }

    it.each<[string, RelatedRepositories]>([
        ['data', { data: IN_OTHER_CAPITALS, work: ELSEWHERE, website: ELSEWHERE }],
        ['main', { data: ELSEWHERE, work: IN_OTHER_CAPITALS, website: ELSEWHERE }],
        ['website', { data: ELSEWHERE, work: ELSEWHERE, website: IN_OTHER_CAPITALS }],
    ])('keeps it while Ines uses it as their %s repository', async (_role, repositories) => {
        await seed(INES_WORK, INES, ELSEWHERE, repositories);

        const { result, removeRepository } = await deleteMariesWork();

        expect(removeRepository).not.toHaveBeenCalled();
        expect(result.kept_repositories).toEqual([
            { repository: 'bakery-cloud/marie-recipes', reason: 'used_by_another_work' },
        ]);
        const left = await dataSource.getRepository(Work).find({ select: { id: true } });
        expect(left.map((row) => row.id)).toEqual([INES_WORK]);
    });

    it('deletes it once when the Work of Ines uses another repository', async () => {
        await seed(INES_WORK, INES, ELSEWHERE, { data: ELSEWHERE, work: ELSEWHERE });

        const { result, removeRepository } = await deleteMariesWork();

        expect(removeRepository).toHaveBeenCalledTimes(1);
        expect(result.deleted_repositories).toEqual(['bakery-cloud/marie-recipes']);
    });
});
