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

import { BadRequestException } from '@nestjs/common';
import { WorkLifecycleService } from '../work-lifecycle.service';
import type { User } from '@src/entities/user.entity';
import type { DeleteWorkDto } from '@src/items-generator/dto';

/**
 * `WorkLifecycleService.deleteWork` — which repositories a delete may reach.
 *
 * The P1 this pins (self-build slice D, EW-766): a Repository Work's data
 * repository is the user's own code repository, and its `work` / `website`
 * roles were never provisioned — but the entity's derived fallbacks
 * (`<slug>`, `<slug>-website`) resolve to real names under the third-party
 * owner. Deleting the Work row must therefore never call the git provider's
 * delete for the kind, whatever the DTO says, and must never `rm` a local
 * checkout it did not make. Every other kind keeps today's behaviour, with
 * one refinement: a role the kind never provisions is skipped instead of
 * attempted against a repository that does not exist.
 */
const user = { id: 'owner-1', username: 'owner' } as User;

interface Mocks {
    workRepository: {
        delete: jest.Mock;
        findByManagedSubdomain: jest.Mock;
        findByDeployProvidersForUserOrSlug: jest.Mock;
        findOtherWorksResolvingToRepository: jest.Mock;
    };
    gitFacade: { getRepositoryIdentity: jest.Mock };
    dataGenerator: { removeRepository: jest.Mock; cleanup: jest.Mock };
    markdownGenerator: { removeRepository: jest.Mock; cleanup: jest.Mock };
    websiteGenerator: { removeRepository: jest.Mock; cleanup: jest.Mock };
    everWorksDns: { removeWorkSubdomain: jest.Mock };
    deployFacade: { prepareWorkDeploymentTeardown: jest.Mock };
}

function makeService(work: Record<string, unknown>): {
    service: WorkLifecycleService;
    mocks: Mocks;
} {
    const mocks: Mocks = {
        workRepository: {
            delete: jest.fn().mockResolvedValue(undefined),
            findByManagedSubdomain: jest.fn().mockResolvedValue(null),
            findByDeployProvidersForUserOrSlug: jest.fn().mockResolvedValue([]),
            findOtherWorksResolvingToRepository: jest.fn().mockResolvedValue([]),
        },
        // Website repository ownership: GitHub still answers the name with the id
        // `directoryWork()` records.
        gitFacade: {
            getRepositoryIdentity: jest.fn(async (owner: string, repo: string) => ({
                id: '4242',
                fullName: `${owner}/${repo}`,
            })),
        },
        dataGenerator: {
            removeRepository: jest.fn().mockResolvedValue(undefined),
            cleanup: jest.fn().mockResolvedValue(undefined),
        },
        markdownGenerator: {
            removeRepository: jest.fn().mockResolvedValue(undefined),
            cleanup: jest.fn().mockResolvedValue(undefined),
        },
        websiteGenerator: {
            removeRepository: jest.fn().mockResolvedValue(undefined),
            cleanup: jest.fn().mockResolvedValue(undefined),
        },
        everWorksDns: { removeWorkSubdomain: jest.fn().mockResolvedValue(undefined) },
        deployFacade: {
            prepareWorkDeploymentTeardown: jest
                .fn()
                .mockResolvedValue({ status: 'skipped', reason: 'not_managed' }),
        },
    };
    const ownership = { ensureIsOwner: jest.fn().mockResolvedValue({ work }) };

    const service = new WorkLifecycleService(
        mocks.workRepository as never,
        {} as never,
        mocks.dataGenerator as never,
        mocks.markdownGenerator as never,
        mocks.websiteGenerator as never,
        {} as never,
        ownership as never,
        mocks.deployFacade as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        mocks.everWorksDns as never,
        {} as never,
        { emit: jest.fn(), emitAsync: jest.fn() } as never,
        {} as never,
        mocks.gitFacade as never,
    );
    return { service, mocks };
}

/**
 * The shape `applyRepositoryWorkSource` persists for
 * `https://github.com/ever-works/ever-works`, with the slug the web form
 * derives by default — i.e. the case where `getMainRepo()`'s `<slug>`
 * fallback names the wrapped repository itself.
 */
function repositoryWork(): Record<string, unknown> {
    return {
        id: 'w-repo',
        kind: 'repo',
        name: 'Platform',
        slug: 'ever-works',
        owner: 'ever-works',
        userId: user.id,
        gitProvider: 'github',
        deployProvider: null,
        sourceRepository: {
            type: 'link_existing',
            owner: 'ever-works',
            repo: 'ever-works',
            relatedRepositories: { data: { owner: 'ever-works', repo: 'ever-works' } },
        },
        getRepoOwner: () => 'ever-works',
        getDataRepo: () => 'ever-works',
        getMainRepo: () => 'ever-works',
        getWebsiteRepo: () => 'ever-works-website',
    };
}

function directoryWork(kind = 'directory'): Record<string, unknown> {
    return {
        id: 'w-dir',
        kind,
        name: 'Best Tools',
        slug: 'best-tools',
        owner: 'acme',
        userId: user.id,
        gitProvider: 'github',
        deployProvider: 'vercel',
        // It recorded making its three repositories (GitHub answers 4242 for each).
        dataRepositoryFullName: 'acme/best-tools-data',
        dataRepositoryId: '4242',
        mainRepositoryFullName: 'acme/best-tools',
        mainRepositoryId: '4242',
        websiteRepositoryFullName: 'acme/best-tools-website',
        websiteRepositoryId: '4242',
        getRepoOwner: () => 'acme',
        getDataRepo: () => 'best-tools-data',
        getMainRepo: () => 'best-tools',
        getWebsiteRepo: () => 'best-tools-website',
    };
}

const ALL_ON: DeleteWorkDto = {
    delete_data_repository: true,
    delete_markdown_repository: true,
    delete_website_repository: true,
};

describe('WorkLifecycleService.deleteWork — Repository Work never reaches the git provider', () => {
    it.each<[string, DeleteWorkDto]>([
        ['an empty DTO (the MCP delete_work default)', {}],
        [
            'every flag explicitly false',
            {
                ...ALL_ON,
                delete_data_repository: false,
                delete_markdown_repository: false,
                delete_website_repository: false,
            },
        ],
        [
            'the work + website flags on (data left unticked)',
            { delete_markdown_repository: true, delete_website_repository: true },
        ],
    ])(
        'deletes only the row with %s — zero removeRepository calls, zero cleanup',
        async (_label, dto) => {
            const { service, mocks } = makeService(repositoryWork());

            const result = await service.deleteWork('w-repo', dto, user);

            expect(result.status).toBe('success');
            expect(result.deleted_repositories).toEqual([]);
            expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-repo');
            expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
            expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
            expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
            // The shared `owner/repo` checkout is not this Work's to remove.
            expect(mocks.dataGenerator.cleanup).not.toHaveBeenCalled();
            expect(mocks.markdownGenerator.cleanup).not.toHaveBeenCalled();
            expect(mocks.websiteGenerator.cleanup).not.toHaveBeenCalled();
            // `deployProvider` is null for the kind, so no CNAME teardown either.
            expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
        },
    );

    it('refuses an EXPLICIT delete_data_repository with a 400 before deleting anything', async () => {
        const { service, mocks } = makeService(repositoryWork());

        await expect(
            service.deleteWork('w-repo', { delete_data_repository: true }, user),
        ).rejects.toBeInstanceOf(BadRequestException);

        expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).not.toHaveBeenCalled();
    });

    it('names the wrapped repository in the refusal so the caller knows what was protected', async () => {
        const { service } = makeService(repositoryWork());

        await expect(
            service.deleteWork('w-repo', { delete_data_repository: true }, user),
        ).rejects.toMatchObject({
            response: expect.objectContaining({
                message: expect.stringMatching(/is a Repository Work.*ever-works\/ever-works/),
            }),
        });
    });
});

describe('WorkLifecycleService.deleteWork — other kinds keep their behaviour', () => {
    it('a directory Work still deletes all three repositories when asked and cleans up its checkouts', async () => {
        const { service, mocks } = makeService(directoryWork());

        const result = await service.deleteWork('w-dir', ALL_ON, user);

        expect(result.deleted_repositories).toEqual([
            'acme/best-tools-data',
            'acme/best-tools',
            'acme/best-tools-website',
        ]);
        expect(mocks.dataGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.markdownGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.websiteGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.dataGenerator.cleanup).toHaveBeenCalledTimes(1);
        expect(mocks.markdownGenerator.cleanup).toHaveBeenCalledTimes(1);
        expect(mocks.websiteGenerator.cleanup).toHaveBeenCalledTimes(1);
    });

    it('the awesome-repo kind is NOT a Repository Work — its data repository is deletable', async () => {
        // Guards against a lazy substring check on the kind name.
        const { service, mocks } = makeService(directoryWork('awesome-repo'));

        await service.deleteWork('w-dir', { delete_data_repository: true }, user);

        expect(mocks.dataGenerator.removeRepository).toHaveBeenCalledTimes(1);
    });

    it('skips a role the kind never provisions instead of deleting a derived name (company → no website repo)', async () => {
        const { service, mocks } = makeService(directoryWork('company'));

        const result = await service.deleteWork('w-dir', ALL_ON, user);

        expect(mocks.dataGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.markdownGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.deleted_repositories).toEqual(['acme/best-tools-data', 'acme/best-tools']);
    });
});

/**
 * The data and the main repository are resolved by name, linked or derived from the slug, and a
 * person can own a repository of that name the Work never made. The delete removes one only
 * with the proof the website repository needs; otherwise it stays, the answer names it, and the
 * Work itself is still deleted.
 */
describe('WorkLifecycleService.deleteWork — the data and main repositories go only when this Work made them', () => {
    const CONTENT_ONLY: DeleteWorkDto = {
        delete_data_repository: true,
        delete_markdown_repository: true,
        delete_website_repository: false,
    };
    const NO_RECORD = {
        dataRepositoryFullName: null,
        dataRepositoryId: null,
        mainRepositoryFullName: null,
        mainRepositoryId: null,
    };

    /** Only these names exist on GitHub, each with the id 4242. */
    function onlyOnGitHub(mocks: Mocks, ...fullNames: string[]): void {
        mocks.gitFacade.getRepositoryIdentity.mockImplementation(
            async (owner: string, repo: string) => {
                const fullName = `${owner}/${repo}`;
                return fullNames.includes(fullName) ? { id: '4242', fullName } : null;
            },
        );
    }

    it('keeps the repository Marie linked as their data repository, and still deletes the Work', async () => {
        const { service, mocks } = makeService({
            ...directoryWork(),
            ...NO_RECORD,
            slug: 'recipes',
            owner: 'marie',
            // "Use your existing repository directly": its id was read, not made here.
            sourceRepository: {
                type: 'link_existing',
                owner: 'marie',
                repo: 'recipes-data',
                repositoryId: '4242',
                relatedRepositories: { data: { owner: 'marie', repo: 'recipes-data' } },
            },
            getRepoOwner: () => 'marie',
            getDataRepo: () => 'recipes-data',
            getMainRepo: () => 'recipes',
        });
        onlyOnGitHub(mocks, 'marie/recipes-data');

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
        expect(result.status).toBe('success');
        expect(result.deleted_repositories).toEqual([]);
        expect(result.kept_repositories).toEqual([
            { repository: 'marie/recipes-data', reason: 'not_proven' },
        ]);
        expect(result.message).toContain(
            'Kept: marie/recipes-data (kept: nothing records that this Work created it, you can delete it on GitHub yourself).',
        );
    });

    it('keeps Marie’s own project that has the name of a main repository never made', async () => {
        const { service, mocks } = makeService({
            ...directoryWork(),
            mainRepositoryFullName: null,
            mainRepositoryId: null,
            slug: 'bakery',
            owner: 'marie',
            dataRepositoryFullName: 'marie/bakery-data',
            getRepoOwner: () => 'marie',
            getDataRepo: () => 'bakery-data',
            getMainRepo: () => 'bakery',
        });

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.dataGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
        expect(result.deleted_repositories).toEqual(['marie/bakery-data']);
        expect(result.kept_repositories).toEqual([
            { repository: 'marie/bakery', reason: 'not_proven' },
        ]);
    });

    it('keeps both when another Work names them', async () => {
        const { service, mocks } = makeService(directoryWork());
        mocks.workRepository.findOtherWorksResolvingToRepository.mockResolvedValue(['w-other']);

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.findOtherWorksResolvingToRepository).toHaveBeenCalledWith(
            'acme',
            'best-tools',
            'w-dir',
        );
        expect(result.kept_repositories).toEqual([
            { repository: 'acme/best-tools-data', reason: 'used_by_another_work' },
            { repository: 'acme/best-tools', reason: 'used_by_another_work' },
        ]);
    });

    it('keeps both when GitHub answers another repository under the name', async () => {
        const { service, mocks } = makeService(directoryWork());
        mocks.gitFacade.getRepositoryIdentity.mockImplementation(
            async (owner: string, repo: string) => ({ id: '9999', fullName: `${owner}/${repo}` }),
        );

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.message).toContain('id 9999');
    });

    it('keeps both, and still deletes the Work, when GitHub cannot be asked', async () => {
        const { service, mocks } = makeService(directoryWork());
        mocks.gitFacade.getRepositoryIdentity.mockRejectedValue(
            Object.assign(new Error('boom'), { status: 502 }),
        );

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
        expect(result.message).toContain('GitHub could not be asked about it (HTTP 502)');
        expect(result.kept_repositories).toEqual([
            { repository: 'acme/best-tools-data', reason: 'not_confirmed' },
            { repository: 'acme/best-tools', reason: 'not_confirmed' },
        ]);
    });

    it('says that a repository may still be there when GitHub does not answer the one it made', async () => {
        const { service, mocks } = makeService(directoryWork());
        onlyOnGitHub(mocks, 'acme/best-tools-data');

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(result.deleted_repositories).toEqual(['acme/best-tools-data']);
        expect(result.kept_repositories).toEqual([
            { repository: 'acme/best-tools', reason: 'not_confirmed' },
        ]);
    });

    it('says so when GitHub refuses the delete, and still deletes the Work', async () => {
        const { service, mocks } = makeService(directoryWork());
        const refusal = Object.assign(new Error('boom'), { status: 403 });
        mocks.dataGenerator.removeRepository.mockRejectedValue(refusal);
        mocks.markdownGenerator.removeRepository.mockRejectedValue(refusal);

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
        expect(result.deleted_repositories).toEqual([]);
        expect(result.message).toContain('acme/best-tools-data (its removal failed: http_403)');
        expect(result.kept_repositories).toEqual([
            { repository: 'acme/best-tools-data', reason: 'not_confirmed' },
            { repository: 'acme/best-tools', reason: 'not_confirmed' },
        ]);
    });

    it('says so for a Work from before the records that has generated', async () => {
        const { service, mocks } = makeService({
            ...directoryWork(),
            ...NO_RECORD,
            generationStartedAt: new Date('2026-09-01T00:00:00.000Z'),
        });
        onlyOnGitHub(mocks);

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(result.kept_repositories).toEqual([
            { repository: 'acme/best-tools-data', reason: 'not_confirmed' },
            { repository: 'acme/best-tools', reason: 'not_confirmed' },
        ]);
        expect(result.message).toContain('GitHub does not answer for it');
        expect(result.message).not.toContain('you can delete it');
    });

    it('names no main repository when the Work recorded only the data repository it made', async () => {
        const { service, mocks } = makeService({
            ...directoryWork(),
            mainRepositoryFullName: null,
            mainRepositoryId: null,
            generationStartedAt: new Date('2026-12-24T00:00:00.000Z'),
        });
        onlyOnGitHub(mocks, 'acme/best-tools-data');

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(result.deleted_repositories).toEqual(['acme/best-tools-data']);
        expect(result).not.toHaveProperty('kept_repositories');
    });

    it('names no repository for a Work that never made one', async () => {
        const { service, mocks } = makeService({ ...directoryWork(), ...NO_RECORD });
        onlyOnGitHub(mocks);

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
        expect(result.message).not.toContain('Kept:');
        expect(result).not.toHaveProperty('kept_repositories');
    });

    it('deletes the one repository of Ever Works Git storage once, by the id its creation recorded', async () => {
        const repository = { owner: 'ever-works-cloud', repo: 'marie-tools' };
        const { service, mocks } = makeService({
            ...directoryWork(),
            ...NO_RECORD,
            storageProvider: 'ever-works-git',
            sourceRepository: {
                type: 'data_repo',
                ...repository,
                repositoryId: '4242',
                relatedRepositories: { data: repository, work: repository },
            },
            getRepoOwner: () => repository.owner,
            getDataRepo: () => repository.repo,
            getMainRepo: () => repository.repo,
        });

        const result = await service.deleteWork('w-dir', CONTENT_ONLY, user);

        expect(mocks.dataGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.deleted_repositories).toEqual(['ever-works-cloud/marie-tools']);
        expect(result.message).not.toContain('Kept:');
    });

    it('asks nothing when the person keeps both anyway', async () => {
        const { service, mocks } = makeService({ ...directoryWork(), ...NO_RECORD });

        const result = await service.deleteWork(
            'w-dir',
            {
                delete_data_repository: false,
                delete_markdown_repository: false,
                delete_website_repository: false,
            },
            user,
        );

        expect(mocks.gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
        expect(result.message).not.toContain('Kept:');
    });
});

/**
 * Works on Ever Works Git storage from before the platform stored the id of the repository it
 * made. Nobody but the platform can delete there, so the delete goes on for the repository
 * recorded for the Work, in the configured organization, that no other Work names.
 */
describe('WorkLifecycleService.deleteWork — an older Work on Ever Works Git storage, without an id', () => {
    const PLATFORM_ORG = 'bakery-cloud';
    const REPOSITORY = { owner: PLATFORM_ORG, repo: 'marie-recipes' };
    const FULL_NAME = 'bakery-cloud/marie-recipes';
    const BOTH: DeleteWorkDto = {
        delete_data_repository: true,
        delete_markdown_repository: true,
        delete_website_repository: false,
    };
    const configuredOrg = process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG;

    beforeEach(() => {
        process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG = 'Bakery-Cloud';
    });

    afterEach(() => {
        if (configuredOrg === undefined) {
            delete process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG;
        } else {
            process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG = configuredOrg;
        }
    });

    function olderWork(
        source: Record<string, unknown> = {},
        repository = REPOSITORY,
    ): Record<string, unknown> {
        return {
            ...directoryWork(),
            slug: 'recipes',
            owner: repository.owner,
            storageProvider: 'ever-works-git',
            dataRepositoryFullName: null,
            dataRepositoryId: null,
            mainRepositoryFullName: null,
            mainRepositoryId: null,
            websiteRepositoryFullName: null,
            websiteRepositoryId: null,
            sourceRepository: {
                type: 'data_repo',
                ...repository,
                relatedRepositories: { data: repository, work: repository },
                ...source,
            },
            getRepoOwner: () => repository.owner,
            getDataRepo: () => repository.repo,
            getMainRepo: () => repository.repo,
            getWebsiteRepo: () => 'recipes-website',
        };
    }

    function expectNothingRemoved(mocks: Mocks): void {
        expect(mocks.dataGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
    }

    it('deletes the repository the platform made for it, once', async () => {
        const { service, mocks } = makeService(olderWork());

        const result = await service.deleteWork('w-dir', BOTH, user);

        expect(mocks.workRepository.findOtherWorksResolvingToRepository).toHaveBeenCalledWith(
            PLATFORM_ORG,
            'marie-recipes',
            'w-dir',
        );
        expect(mocks.dataGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(mocks.markdownGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.deleted_repositories).toEqual([FULL_NAME]);
        expect(result).not.toHaveProperty('kept_repositories');
    });

    it('deletes it for "Delete markdown repository" alone, as before', async () => {
        const { service, mocks } = makeService(olderWork());

        const result = await service.deleteWork(
            'w-dir',
            { ...BOTH, delete_data_repository: false },
            user,
        );

        expect(mocks.markdownGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(result.deleted_repositories).toEqual([FULL_NAME]);
    });

    it('keeps it once it lives under another owner, who can delete it on GitHub', async () => {
        const claimed = { owner: 'marie', repo: 'marie-recipes' };
        const { service, mocks } = makeService(olderWork({}, claimed));

        const result = await service.deleteWork('w-dir', BOTH, user);

        expectNothingRemoved(mocks);
        expect(result.kept_repositories).toEqual([
            { repository: 'marie/marie-recipes', reason: 'not_proven' },
        ]);
    });

    it('keeps it when another Work names it', async () => {
        const { service, mocks } = makeService(olderWork());
        mocks.workRepository.findOtherWorksResolvingToRepository.mockResolvedValue(['w-ines']);

        const result = await service.deleteWork('w-dir', BOTH, user);

        expectNothingRemoved(mocks);
        expect(result.kept_repositories).toEqual([
            { repository: FULL_NAME, reason: 'used_by_another_work' },
        ]);
    });

    it('keeps it when the other Works cannot be listed', async () => {
        const { service, mocks } = makeService(olderWork());
        mocks.workRepository.findOtherWorksResolvingToRepository.mockRejectedValue(
            new Error('database is gone'),
        );

        const result = await service.deleteWork('w-dir', BOTH, user);

        expectNothingRemoved(mocks);
        expect(result.kept_repositories).toEqual([
            { repository: FULL_NAME, reason: 'platform_storage' },
        ]);
    });

    it.each(['9999', 'R_kg'])('keeps it when the recorded id %s does not fit', async (id) => {
        const { service, mocks } = makeService(olderWork({ repositoryId: id }));

        const result = await service.deleteWork('w-dir', BOTH, user);

        expectNothingRemoved(mocks);
        expect(result.kept_repositories).toEqual([
            { repository: FULL_NAME, reason: 'platform_storage' },
        ]);
    });

    it('keeps it when GitHub answers another repository for the name', async () => {
        const { service, mocks } = makeService(olderWork());
        mocks.gitFacade.getRepositoryIdentity.mockResolvedValue({
            id: '4242',
            fullName: 'ines/recipes',
        });

        const result = await service.deleteWork('w-dir', BOTH, user);

        expectNothingRemoved(mocks);
        expect(result.message).toContain('GitHub answers ines/recipes (id 4242)');
    });

    it('keeps a name derived from the slug, which another account can share', async () => {
        const { service, mocks } = makeService({
            ...olderWork({ relatedRepositories: { work: REPOSITORY } }),
            getDataRepo: () => 'recipes-data',
        });

        const result = await service.deleteWork(
            'w-dir',
            { ...BOTH, delete_markdown_repository: false },
            user,
        );

        expectNothingRemoved(mocks);
        expect(result.kept_repositories).toEqual([
            { repository: 'bakery-cloud/recipes-data', reason: 'platform_storage' },
        ]);
        expect(result.message).toContain('support can remove it');
    });

    it('goes by the configured organization, not by a fixed name', async () => {
        process.env.EVER_WORKS_CUSTOMERS_GITHUB_ORG = 'another-cloud';
        const { service, mocks } = makeService(olderWork());

        await service.deleteWork('w-dir', BOTH, user);

        expectNothingRemoved(mocks);
    });
});

/**
 * Website repository ownership. A website repository is named after the slug, a slug is
 * unique per account only, and managed storage keeps every account's repositories — of every
 * environment — in one org, worked with the platform's token: two Works with the same slug
 * resolve to ONE repository. The delete removes it only when this Work recorded making it, no
 * other Work names it, and GitHub still answers the recorded id under that name; otherwise it
 * stays, with one log line and a note in the response. The Work itself is always deleted.
 */
describe('WorkLifecycleService.deleteWork — the website repository goes only when it is provably this Work’s', () => {
    const WEBSITE_ONLY: DeleteWorkDto = {
        delete_data_repository: false,
        delete_markdown_repository: false,
        delete_website_repository: true,
    };

    function managedWork(record: Record<string, unknown> = {}): Record<string, unknown> {
        return {
            ...directoryWork(),
            id: 'w-managed-site',
            slug: 'tools',
            owner: 'ever-works-cloud',
            storageProvider: 'ever-works-git',
            websiteRepositoryFullName: null,
            websiteRepositoryId: null,
            getRepoOwner: () => 'ever-works-cloud',
            getWebsiteRepo: () => 'tools-website',
            ...record,
        };
    }

    it('deletes the website repository this Work recorded making, after checking GitHub and the other Works', async () => {
        const { service, mocks } = makeService(
            managedWork({
                websiteRepositoryFullName: 'ever-works-cloud/tools-website',
                websiteRepositoryId: '4242',
            }),
        );

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.workRepository.findOtherWorksResolvingToRepository).toHaveBeenCalledWith(
            'ever-works-cloud',
            'tools-website',
            'w-managed-site',
        );
        expect(mocks.gitFacade.getRepositoryIdentity).toHaveBeenCalledWith(
            'ever-works-cloud',
            'tools-website',
            { userId: user.id, providerId: 'github', workId: 'w-managed-site' },
        );
        expect(mocks.websiteGenerator.removeRepository).toHaveBeenCalledTimes(1);
        expect(result.deleted_repositories).toEqual(['ever-works-cloud/tools-website']);
    });

    it('keeps a <slug>-website it has no record of making (another account’s Work may use it), and still deletes the Work', async () => {
        const { service, mocks } = makeService(managedWork());
        const warn = jest
            .spyOn((service as unknown as { logger: { warn: () => void } }).logger, 'warn')
            .mockImplementation(() => undefined);

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-managed-site');
        expect(result.status).toBe('success');
        expect(result.deleted_repositories).toEqual([]);
        expect(result.message).toContain(
            'Kept: ever-works-cloud/tools-website (kept: this Work has no record of creating it',
        );
        expect(result.kept_repositories).toEqual([
            { repository: 'ever-works-cloud/tools-website', reason: 'platform_storage' },
        ]);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining(
                'Work w-managed-site: kept website repository ever-works-cloud/tools-website: this Work has no record',
            ),
        );
    });

    it('says nothing on the screen about a reserved name it never made a website under', async () => {
        const { service, mocks } = makeService(
            managedWork({ websiteRepositoryFullName: 'ever-works-cloud/tools-website' }),
        );

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result).not.toHaveProperty('kept_repositories');
    });

    it('keeps it when another Work of this database names it', async () => {
        const { service, mocks } = makeService(
            managedWork({
                websiteRepositoryFullName: 'ever-works-cloud/tools-website',
                websiteRepositoryId: '4242',
            }),
        );
        mocks.workRepository.findOtherWorksResolvingToRepository.mockResolvedValue(['w-other']);

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
        expect(result.message).toContain('(kept: 1 other Work(s) name it)');
        expect(result.kept_repositories).toEqual([
            { repository: 'ever-works-cloud/tools-website', reason: 'used_by_another_work' },
        ]);
    });

    it('keeps it when GitHub answers another repository under that name', async () => {
        const { service, mocks } = makeService(
            managedWork({
                websiteRepositoryFullName: 'ever-works-cloud/tools-website',
                websiteRepositoryId: '4242',
            }),
        );
        mocks.gitFacade.getRepositoryIdentity.mockResolvedValue({
            id: '9999',
            fullName: 'ever-works-cloud/tools-website',
        });

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.message).toContain('id 9999');
    });

    it('keeps it, and still deletes the Work, when GitHub cannot be asked', async () => {
        const { service, mocks } = makeService(
            managedWork({
                websiteRepositoryFullName: 'ever-works-cloud/tools-website',
                websiteRepositoryId: '4242',
            }),
        );
        mocks.gitFacade.getRepositoryIdentity.mockRejectedValue(
            Object.assign(new Error('boom'), { status: 502 }),
        );

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-managed-site');
        expect(result.status).toBe('success');
        expect(result.message).toContain('GitHub could not be asked about it (HTTP 502)');
    });

    it('names the website it recorded under another account, which stays, next to the one it resolves to now', async () => {
        const { service, mocks } = makeService({
            ...directoryWork(),
            // Recorded under Mara's own account; the Work resolves to the studio's now.
            websiteRepositoryFullName: 'mara-lind/best-tools-website',
            websiteRepositoryId: '4242',
            getRepoOwner: () => 'mara-lind-studio',
        });

        const result = await service.deleteWork('w-dir', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-dir');
        expect(result.status).toBe('success');
        expect(result.deleted_repositories).toEqual([]);
        expect(result.kept_repositories).toEqual([
            { repository: 'mara-lind-studio/best-tools-website', reason: 'not_proven' },
            { repository: 'mara-lind/best-tools-website', reason: 'recorded_under_another_name' },
        ]);
        expect(result.message).toContain(
            'mara-lind/best-tools-website (kept: this Work recorded it as its website under another account or name than the one it uses now)',
        );
    });

    it('says to ask support for a website it recorded under another name in the platform organization', async () => {
        const { service, mocks } = makeService(
            managedWork({
                websiteRepositoryFullName: 'ever-works-cloud/tools-2025',
                websiteRepositoryId: '4242',
            }),
        );

        const result = await service.deleteWork('w-managed-site', WEBSITE_ONLY, user);

        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.kept_repositories).toEqual([
            { repository: 'ever-works-cloud/tools-website', reason: 'platform_storage' },
            { repository: 'ever-works-cloud/tools-2025', reason: 'platform_storage' },
        ]);
    });

    it('names no recorded website when the caller keeps the website repository', async () => {
        const { service } = makeService({
            ...directoryWork(),
            websiteRepositoryFullName: 'mara-lind/best-tools-website',
            websiteRepositoryId: '4242',
            getRepoOwner: () => 'mara-lind-studio',
        });

        const result = await service.deleteWork(
            'w-dir',
            { ...WEBSITE_ONLY, delete_website_repository: false },
            user,
        );

        expect(result).not.toHaveProperty('kept_repositories');
        expect(result.message).not.toContain('mara-lind/best-tools-website');
    });

    it('asks nothing when the caller keeps the website repository anyway', async () => {
        const { service, mocks } = makeService(managedWork());

        const result = await service.deleteWork(
            'w-managed-site',
            { ...WEBSITE_ONLY, delete_website_repository: false },
            user,
        );

        expect(mocks.workRepository.findOtherWorksResolvingToRepository).not.toHaveBeenCalled();
        expect(mocks.gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
        expect(mocks.websiteGenerator.removeRepository).not.toHaveBeenCalled();
        expect(result.message).not.toContain('Kept:');
    });
});

/**
 * A managed-hosting Work's site is served by its Ingress on the works cluster.
 * Since the `ever.works` zone carries a proxied `*.ever.works` wildcard routed to
 * that ingress, removing the Work's DNS record alone leaves the site public; the
 * delete must also remove its Kubernetes objects. Best effort, like the DNS
 * removal: nothing in the teardown may block or fail the delete.
 */
describe('WorkLifecycleService.deleteWork — managed hosting removes the cluster objects', () => {
    function managedWork(
        deployProvider: 'ever-works' | 'k8s' = 'ever-works',
    ): Record<string, unknown> {
        return { ...directoryWork(), id: 'w-managed', slug: 'best-tools', deployProvider };
    }

    function readyTeardown(run: jest.Mock) {
        return {
            status: 'ready',
            namespace: 'ever-works-tenants-owner-1',
            objectName: 'best-tools-website',
            run,
        };
    }

    const removedAll = {
        location: 'ever-works-tenants-owner-1',
        removed: [
            { kind: 'Ingress', name: 'best-tools-website' },
            { kind: 'Service', name: 'best-tools-website' },
            { kind: 'Deployment', name: 'best-tools-website' },
        ],
        absent: [],
        kept: [],
        failed: [],
    };

    it.each(['ever-works', 'k8s'] as const)(
        'a %s Work: resolves the target before the row goes, removes the DNS record after it, then the objects',
        async (provider) => {
            const { service, mocks } = makeService(managedWork(provider));
            const order: string[] = [];
            const run = jest.fn(async () => {
                order.push('teardown');
                return removedAll;
            });
            mocks.deployFacade.prepareWorkDeploymentTeardown.mockImplementation(async () => {
                order.push('prepare');
                return readyTeardown(run);
            });
            mocks.workRepository.delete.mockImplementation(async () => {
                order.push('row-deleted');
            });
            mocks.everWorksDns.removeWorkSubdomain.mockImplementation(async () => {
                order.push('dns');
            });

            const result = await service.deleteWork('w-managed', {}, user);

            expect(result.status).toBe('success');
            expect(mocks.deployFacade.prepareWorkDeploymentTeardown).toHaveBeenCalledWith({
                userId: user.id,
                workId: 'w-managed',
            });
            expect(run).toHaveBeenCalledTimes(1);
            // The DNS step first: it does not wait on the cluster, which may be slow.
            expect(order).toEqual(
                provider === 'ever-works'
                    ? ['prepare', 'row-deleted', 'dns', 'teardown']
                    : ['prepare', 'row-deleted', 'teardown'],
            );
        },
    );

    it('does not hold the delete on a cluster that does not answer: the teardown goes on in the background', async () => {
        const { service, mocks } = makeService(managedWork());
        (service as unknown as { deploymentTeardownWaitMs: number }).deploymentTeardownWaitMs = 20;
        const logger = (service as unknown as { logger: { warn: jest.Mock; log: jest.Mock } })
            .logger;
        const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        const log = jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        let finish: (value: typeof removedAll) => void = () => undefined;
        const run = jest.fn(
            () =>
                new Promise<typeof removedAll>((resolve) => {
                    finish = resolve;
                }),
        );
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(mocks.everWorksDns.removeWorkSubdomain).toHaveBeenCalledWith('best-tools');
        expect(warn.mock.calls.map(([message]) => String(message))).toContainEqual(
            expect.stringContaining('goes on in the background'),
        );
        expect(log.mock.calls.some(([message]) => String(message).includes('removed'))).toBe(false);

        // When it ends, its outcome is still logged.
        finish(removedAll);
        await new Promise((resolve) => setImmediate(resolve));
        expect(log.mock.calls.map(([message]) => String(message))).toContainEqual(
            expect.stringContaining(
                'removed Ingress/best-tools-website, Service/best-tools-website, Deployment/best-tools-website',
            ),
        );
    });

    it('logs a failed object by its reason code, never by its message', async () => {
        const { service, mocks } = makeService(managedWork());
        const logger = (service as unknown as { logger: { error: jest.Mock } }).logger;
        const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
        const run = jest.fn().mockResolvedValue({
            ...removedAll,
            failed: [
                {
                    kind: 'Ingress',
                    name: 'best-tools-website',
                    error: 'ingresses is forbidden: User "system:serviceaccount:works:deployer"',
                    code: 'UNAUTHORIZED',
                },
            ],
        });
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));

        await service.deleteWork('w-managed', {}, user);

        const messages = error.mock.calls.map(([message]) => String(message));
        expect(messages).toContainEqual(
            expect.stringContaining('could not remove Ingress/best-tools-website (UNAUTHORIZED)'),
        );
        expect(messages.join('\n')).not.toContain('forbidden');
    });

    it('says where the Work was last deployed when that is not where the teardown looks', async () => {
        const { service, mocks } = makeService(managedWork());
        const logger = (service as unknown as { logger: { warn: jest.Mock } }).logger;
        const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        const run = jest.fn().mockResolvedValue(removedAll);
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue({
            ...readyTeardown(run),
            staleTarget: 'ever-works-tenants-owner-1/old-tools-website',
        });

        await service.deleteWork('w-managed', {}, user);

        expect(warn.mock.calls.map(([message]) => String(message))).toContainEqual(
            expect.stringContaining(
                'its cached deploy target is ever-works-tenants-owner-1/old-tools-website',
            ),
        );
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('a result that cannot even be logged does not fail the delete', async () => {
        const { service, mocks } = makeService(managedWork());
        const logger = (service as unknown as { logger: { log: jest.Mock } }).logger;
        jest.spyOn(logger, 'log').mockImplementation(() => {
            throw new Error('log sink down');
        });
        const run = jest.fn().mockResolvedValue(removedAll);
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));

        await expect(service.deleteWork('w-managed', {}, user)).resolves.toMatchObject({
            status: 'success',
        });
    });

    it.each([
        [
            'the stale-target warning',
            { staleTarget: 'ever-works-tenants-owner-1/old-tools-website' },
            0,
        ],
        ['the timeout warning', {}, 20],
    ])('a logger that throws on %s does not fail the delete', async (_label, extra, waitMs) => {
        const { service, mocks } = makeService(managedWork());
        if (waitMs) {
            (service as unknown as { deploymentTeardownWaitMs: number }).deploymentTeardownWaitMs =
                waitMs;
        }
        const logger = (service as unknown as { logger: { warn: jest.Mock } }).logger;
        const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {
            throw new Error('log sink down');
        });
        // A teardown that never ends, for the timeout case; an immediate one otherwise.
        const run = waitMs
            ? jest.fn(() => new Promise<typeof removedAll>(() => undefined))
            : jest.fn().mockResolvedValue(removedAll);
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue({
            ...readyTeardown(run),
            ...extra,
        });

        await expect(service.deleteWork('w-managed', {}, user)).resolves.toMatchObject({
            status: 'success',
        });
        // The warning was attempted, and the teardown still ran.
        expect(warn).toHaveBeenCalled();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('says so when nothing was left to remove', async () => {
        const { service, mocks } = makeService(managedWork());
        const logger = (service as unknown as { logger: { log: jest.Mock } }).logger;
        const log = jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        const run = jest.fn().mockResolvedValue({
            location: 'ever-works-tenants-owner-1',
            removed: [],
            absent: [
                { kind: 'Ingress', name: 'best-tools-website' },
                { kind: 'Service', name: 'best-tools-website' },
            ],
            kept: [],
            failed: [],
        });
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));

        await service.deleteWork('w-managed', {}, user);

        const lines = log.mock.calls
            .map(([message]) => String(message))
            .filter((message) => message.includes('ever-works-tenants-owner-1/best-tools-website'));
        expect(lines).toEqual([
            'Work w-managed: nothing was left in ever-works-tenants-owner-1/best-tools-website to remove ' +
                '(Ingress/best-tools-website, Service/best-tools-website already gone)',
        ]);
    });

    it('a Vercel Work never asks for a cluster teardown', async () => {
        const { service, mocks } = makeService(directoryWork());

        await service.deleteWork('w-dir', {}, user);

        expect(mocks.deployFacade.prepareWorkDeploymentTeardown).not.toHaveBeenCalled();
    });

    it('a skipped preparation removes nothing and the delete goes on', async () => {
        const { service, mocks } = makeService(managedWork());
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue({
            status: 'skipped',
            reason: 'shared',
            detail: 'Work w-other deploys to ever-works-tenants-owner-1/best-tools-website too',
        });

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-managed');
        expect(mocks.everWorksDns.removeWorkSubdomain).toHaveBeenCalledWith('best-tools');
    });

    it('a skipped preparation whose warning cannot be logged does not block the delete (review n5)', async () => {
        const { service, mocks } = makeService(managedWork());
        const logger = (service as unknown as { logger: { warn: jest.Mock } }).logger;
        jest.spyOn(logger, 'warn').mockImplementation(() => {
            throw new Error('log sink down');
        });
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue({
            status: 'skipped',
            reason: 'not_cluster_owner',
            detail: 'EVER_WORKS_K8S_WORKS_CLUSTER_OWNER is not true in this environment',
        });

        await expect(service.deleteWork('w-managed', {}, user)).resolves.toMatchObject({
            status: 'success',
        });
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-managed');
    });

    it('a preparation that throws does not block the delete', async () => {
        const { service, mocks } = makeService(managedWork());
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockRejectedValue(new Error('boom'));

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(mocks.workRepository.delete).toHaveBeenCalledWith('w-managed');
        expect(mocks.everWorksDns.removeWorkSubdomain).toHaveBeenCalledWith('best-tools');
    });

    it('a teardown that throws does not fail the delete, and the DNS record is still removed', async () => {
        const { service, mocks } = makeService(managedWork());
        const run = jest.fn().mockRejectedValue(new Error('cluster unreachable'));
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(run).toHaveBeenCalledTimes(1);
        expect(mocks.everWorksDns.removeWorkSubdomain).toHaveBeenCalledWith('best-tools');
    });

    it('a partial teardown (some objects kept or failed) still answers success', async () => {
        const { service, mocks } = makeService(managedWork());
        const run = jest.fn().mockResolvedValue({
            ...removedAll,
            removed: [{ kind: 'Service', name: 'best-tools-website' }],
            kept: [{ kind: 'Ingress', name: 'best-tools-website', reason: 'other_manager' }],
            failed: [{ kind: 'Deployment', name: 'best-tools-website', error: 'forbidden' }],
        });
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
    });

    it('does not remove anything when the row delete itself fails', async () => {
        const { service, mocks } = makeService(managedWork());
        const run = jest.fn().mockResolvedValue(removedAll);
        mocks.deployFacade.prepareWorkDeploymentTeardown.mockResolvedValue(readyTeardown(run));
        mocks.workRepository.delete.mockRejectedValue(new Error('db down'));

        await expect(service.deleteWork('w-managed', {}, user)).rejects.toBeDefined();

        expect(run).not.toHaveBeenCalled();
        expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
    });
});

/**
 * #3337 review M5: the `<slug>.<root>` record goes with an `ever-works` Work only
 * when that Work holds the name. A slug is not unique across tenants, and since
 * #3327 the DNS provider only guards against records off the managed target, so
 * a record on it that serves another Work would otherwise be deleted too.
 */
describe('WorkLifecycleService.deleteWork — the slug DNS record goes only with the Work that holds it', () => {
    function everWorksWork(managedSubdomain: string | null): Record<string, unknown> {
        return {
            ...directoryWork(),
            id: 'w-managed',
            slug: 'best-tools',
            deployProvider: 'ever-works',
            managedSubdomain,
        };
    }

    it('removes it when the Work holds the managed subdomain claim on its slug', async () => {
        const { service, mocks } = makeService(everWorksWork('best-tools'));

        await service.deleteWork('w-managed', {}, user);

        expect(mocks.workRepository.findByManagedSubdomain).toHaveBeenCalledWith('best-tools');
        expect(mocks.workRepository.findByDeployProvidersForUserOrSlug).not.toHaveBeenCalled();
        expect(mocks.everWorksDns.removeWorkSubdomain).toHaveBeenCalledWith('best-tools');
    });

    it('a logger that throws on a kept-record warning does not fail the delete (review n5)', async () => {
        const { service, mocks } = makeService(everWorksWork(null));
        mocks.workRepository.findByManagedSubdomain.mockResolvedValue({ id: 'w-other' });
        const logger = (service as unknown as { logger: { warn: jest.Mock } }).logger;
        const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {
            throw new Error('log sink down');
        });

        await expect(service.deleteWork('w-managed', {}, user)).resolves.toMatchObject({
            status: 'success',
        });
        expect(warn).toHaveBeenCalled();
        // The record is still kept: the claim decided it, not the log line.
        expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
    });

    it('keeps it when ANOTHER Work holds the managed subdomain claim on that slug', async () => {
        const { service, mocks } = makeService(everWorksWork(null));
        mocks.workRepository.findByManagedSubdomain.mockResolvedValue({ id: 'w-other' });

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
    });

    it('removes it for a Work from before managed subdomains when no other ever-works Work has the slug', async () => {
        const { service, mocks } = makeService(everWorksWork(null));

        await service.deleteWork('w-managed', {}, user);

        expect(mocks.workRepository.findByDeployProvidersForUserOrSlug).toHaveBeenCalledWith(
            ['ever-works'],
            '',
            'best-tools',
        );
        expect(mocks.everWorksDns.removeWorkSubdomain).toHaveBeenCalledWith('best-tools');
    });

    it('keeps it for a Work from before managed subdomains when another ever-works Work has the same slug', async () => {
        const { service, mocks } = makeService(everWorksWork(null));
        mocks.workRepository.findByDeployProvidersForUserOrSlug.mockResolvedValue([
            { id: 'w-other-tenant', slug: 'best-tools', deployProvider: 'ever-works' },
        ]);

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
    });

    it('keeps it when the owner of the name cannot be checked, and the delete still succeeds', async () => {
        const { service, mocks } = makeService(everWorksWork('best-tools'));
        mocks.workRepository.findByManagedSubdomain.mockRejectedValue(new Error('db down'));

        const result = await service.deleteWork('w-managed', {}, user);

        expect(result.status).toBe('success');
        expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
    });

    it('never looks at DNS ownership for a Work on another provider', async () => {
        const { service, mocks } = makeService(directoryWork());

        await service.deleteWork('w-dir', {}, user);

        expect(mocks.workRepository.findByManagedSubdomain).not.toHaveBeenCalled();
        expect(mocks.everWorksDns.removeWorkSubdomain).not.toHaveBeenCalled();
    });
});
