jest.mock('node:fs/promises', () => ({
    rm: jest.fn().mockResolvedValue(undefined),
}));

import { ConflictException } from '@nestjs/common';
import { WebsiteGeneratorService } from './website-generator.service';
import { WebsiteRepositoryCreationMethod } from '../../items-generator/dto/create-items-generator.dto';
import type { GitFacadeService } from '../../facades/git.facade';
import type { BranchSyncService } from './branch-sync.service';
import type { WebsiteTemplateResolverService } from './website-template-resolver.service';
import type { WorkRepository } from '../../database/repositories/work.repository';
import type { Work } from '../../entities/work.entity';
import type { User } from '../../entities/user.entity';

/**
 * Website repository ownership at creation. The provider's create hands back an EXISTING
 * repository of the same name (without an id) and the template is then force-pushed over it,
 * while a website repository name is derived from the slug and managed storage keeps every
 * account's repositories in one org. So the website create records the repository it MADE,
 * and reuses one it FOUND only when it is provably this Work's, when it is empty, or, for a Work
 * from before the record, when no other Work names it and it shows it is this Work's website.
 * GitHub and the database are mocks; nothing is pushed anywhere.
 */

const ORG = 'ever-works-cloud';
const WORK_ID = '0f1e2d3c-4b5a-4968-8776-655443322110';
const TEMPLATE = {
    id: 'classic',
    name: 'Classic',
    description: 'Classic template',
    owner: 'ever-works',
    repo: 'directory-web-template',
    branch: 'main',
    syncBranches: ['main'],
    betaBranch: 'main',
};

interface WorkState {
    websiteRepositoryFullName?: string | null;
    websiteRepositoryId?: string | null;
    /** false: a Work made in the app, with no source repository. */
    imported?: boolean;
}

const SOURCE = {
    url: `https://github.com/${ORG}/alice-tools`,
    owner: ORG,
    repo: 'alice-tools',
    type: 'data_repo',
    importedAt: new Date('2026-12-01T00:00:00.000Z'),
    relatedRepositories: {
        data: { owner: ORG, repo: 'alice-tools' },
        work: { owner: ORG, repo: 'alice-tools' },
    },
};

/** A commit of the template's own history, as the setup pushes it into a website. */
const TEMPLATE_COMMIT = '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d';
/** A commit somebody made in their own repository. */
const OWN_COMMIT = '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432';

function managedWork(state: WorkState = {}): Work {
    const work = {
        id: WORK_ID,
        name: 'Tools',
        slug: 'tools',
        gitProvider: 'github',
        organization: true,
        user: { id: 'user-1' },
        websiteRepositoryFullName: state.websiteRepositoryFullName ?? null,
        websiteRepositoryId: state.websiteRepositoryId ?? null,
        sourceRepository: state.imported === false ? undefined : structuredClone(SOURCE),
        getRepoOwner(): string {
            return ORG;
        },
        getWebsiteRepo(): string {
            return (
                (this as { sourceRepository?: Work['sourceRepository'] }).sourceRepository
                    ?.relatedRepositories?.website?.repo ?? 'tools-website'
            );
        },
        resolveCommitter: () => ({ name: 'Alice', email: 'alice@example.test' }),
    };
    return work as unknown as Work;
}

const user = { id: 'user-1' } as User;

function repository(name: string, id?: string) {
    return {
        owner: ORG,
        name,
        fullName: `${ORG}/${name}`,
        defaultBranch: 'main',
        isPrivate: true,
        url: `https://github.com/${ORG}/${name}`,
        cloneUrl: `https://github.com/${ORG}/${name}.git`,
        ...(id ? { id } : {}),
    };
}

function harness(options: {
    created: Array<(ReturnType<typeof repository> & { empty?: boolean }) | null>;
    identity?: { id: string; fullName: string } | null;
    others?: string[];
    /** The found repository's recent `package.json` commits; by default one of the template's. */
    commits?: string[] | Error;
    finishedRun?: boolean;
}) {
    const queue = [...options.created];
    const gitFacade = {
        cloneOrPull: jest.fn().mockResolvedValue('/tmp/template'),
        createRepository: jest.fn(async () => queue.shift()),
        createRepositoryFromTemplate: jest.fn(async () => queue.shift()),
        getRepositoryIdentity: jest.fn().mockResolvedValue(options.identity ?? null),
        getCloneUrl: jest.fn(
            (_provider: string, owner: string, name: string) =>
                `https://github.com/${owner}/${name}.git`,
        ),
        getLocalDir: jest.fn().mockReturnValue('/tmp/website'),
        replaceRemote: jest.fn().mockResolvedValue(undefined),
        removeLocalDir: jest.fn().mockResolvedValue(undefined),
        push: jest.fn().mockResolvedValue(undefined),
        updateRepository: jest.fn().mockResolvedValue({}),
        listBranches: jest
            .fn()
            .mockResolvedValue([{ name: 'main', commit: 'abc', isDefault: true }]),
        getLatestCommit: jest.fn().mockResolvedValue({
            sha: 'abc',
            message: 'Add opening hours',
            author: { name: 'Alice', email: 'alice@example.test' },
            date: '2026-12-01T00:00:00Z',
        }),
        getRepositoryTree: jest.fn().mockResolvedValue({ entries: [], truncated: false }),
        listFileCommits: jest.fn(async () => {
            const commits = options.commits ?? [TEMPLATE_COMMIT];
            if (commits instanceof Error) throw commits;
            return commits.map((sha) => ({
                sha,
                message: 'Change dependencies',
                author: { name: 'Alice', email: 'alice@example.test' },
                date: '2026-12-01T00:00:00Z',
            }));
        }),
        // The template knows its own commits only.
        getCommitShaForRef: jest.fn(async (_owner: string, _repo: string, sha: string) =>
            sha === TEMPLATE_COMMIT ? sha : null,
        ),
    };
    const branchSync = {
        syncFromTemplate: jest.fn().mockResolvedValue({
            totalBranches: 1,
            synced: 1,
            skipped: 0,
            errors: 0,
            results: [],
        }),
        addMissingFromTemplate: jest.fn().mockResolvedValue({
            totalBranches: 1,
            synced: 0,
            skipped: 1,
            errors: 0,
            results: [],
        }),
    };
    const resolver = {
        resolve: jest.fn().mockResolvedValue(TEMPLATE),
        resolveForWork: jest.fn().mockResolvedValue(TEMPLATE),
    };
    const works = {
        findOtherWorksResolvingToRepository: jest.fn().mockResolvedValue(options.others ?? []),
        findOtherWebsiteWorks: jest
            .fn()
            .mockResolvedValue(
                (options.others ?? []).map((id) => ({ id, userId: 'user-1', recordedId: null })),
            ),
        findById: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue(null),
        hasFinishedGeneration: jest.fn().mockResolvedValue(options.finishedRun ?? false),
    };
    const service = new WebsiteGeneratorService(
        gitFacade as unknown as GitFacadeService,
        branchSync as unknown as BranchSyncService,
        resolver as unknown as WebsiteTemplateResolverService,
        undefined,
        works as unknown as WorkRepository,
    );
    // The clone helper is not under test.
    jest.spyOn(service as never, 'waitForTargetRepository' as never).mockResolvedValue(
        undefined as never,
    );
    return { service, gitFacade, branchSync, works };
}

describe('WebsiteGeneratorService — website repository ownership at creation', () => {
    it('records the repository a create MADE (its id came back) on the Work, in memory too', async () => {
        const { service, works, gitFacade } = harness({
            created: [repository('tools-website', '555')],
        });
        const work = managedWork({ websiteRepositoryFullName: `${ORG}/tools-website` });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(works.update).toHaveBeenCalledWith(WORK_ID, {
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '555',
        });
        expect(work.websiteRepositoryId).toBe('555');
        expect(gitFacade.push).toHaveBeenCalledTimes(1);
        expect(gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
    });

    it('refuses a found repository that is the website of another Work, before anything is pushed', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
            others: ['w-other-account'],
        });

        await expect(
            service.initialize(managedWork(), user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toBeInstanceOf(ConflictException);

        expect(works.findOtherWebsiteWorks).toHaveBeenCalledWith(ORG, 'tools-website', WORK_ID);
        expect(gitFacade.replaceRemote).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.syncFromTemplate).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
    });

    it('a refusal in create-using-template is not swallowed by the duplicate fallback', async () => {
        const { service, gitFacade, branchSync } = harness({
            created: [repository('tools-website'), repository('tools-website')],
            others: ['w-other-account'],
        });

        await expect(
            service.initialize(
                managedWork(),
                user,
                WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE,
            ),
        ).rejects.toMatchObject({
            response: expect.objectContaining({ code: 'website_repository_not_owned' }),
        });
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.syncFromTemplate).not.toHaveBeenCalled();
    });

    it('reuses a found repository GitHub answers with the id this Work recorded (a regeneration), without pushing over its branches', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
            identity: { id: '555', fullName: `${ORG}/tools-website` },
            others: ['w-would-not-matter'],
        });
        const work = managedWork({
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '555',
        });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(gitFacade.getRepositoryIdentity).toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.syncFromTemplate).not.toHaveBeenCalled();
        expect(branchSync.addMissingFromTemplate).toHaveBeenCalledTimes(1);
        expect(works.update).not.toHaveBeenCalled();
    });

    it('refuses a found repository GitHub answers with ANOTHER id than the one recorded', async () => {
        const { service, gitFacade } = harness({
            created: [repository('tools-website')],
            identity: { id: '999', fullName: `${ORG}/tools-website` },
        });
        const work = managedWork({
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '555',
        });

        await expect(
            service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it('takes the Work’s unique name when the reserved name is taken, records it and moves the website role', async () => {
        const { service, gitFacade, works } = harness({
            created: [repository('tools-website'), repository('tools-website-0f1e2d3', '777')],
        });
        const work = managedWork({ websiteRepositoryFullName: `${ORG}/tools-website` });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(gitFacade.createRepository).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({ name: 'tools-website-0f1e2d3', organization: ORG }),
            expect.anything(),
        );
        expect(works.update).toHaveBeenCalledWith(
            WORK_ID,
            expect.objectContaining({
                websiteRepositoryFullName: `${ORG}/tools-website-0f1e2d3`,
                websiteRepositoryId: '777',
                sourceRepository: expect.objectContaining({
                    relatedRepositories: expect.objectContaining({
                        website: { owner: ORG, repo: 'tools-website-0f1e2d3' },
                        data: { owner: ORG, repo: 'alice-tools' },
                    }),
                }),
            }),
        );
        expect(work.getWebsiteRepo()).toBe('tools-website-0f1e2d3');
        expect(gitFacade.replaceRemote).toHaveBeenCalledWith(
            'github',
            '/tmp/template',
            'origin',
            `https://github.com/${ORG}/tools-website-0f1e2d3.git`,
        );
        // The repository that was already there is never written to.
        expect(gitFacade.push).toHaveBeenCalledTimes(1);
    });

    it('refuses when the reserved name and the unique name are both taken by repositories it did not make', async () => {
        const { service, gitFacade, works } = harness({
            created: [repository('tools-website'), repository('tools-website-0f1e2d3')],
        });

        await expect(
            service.initialize(
                managedWork({ websiteRepositoryFullName: `${ORG}/tools-website` }),
                user,
                WebsiteRepositoryCreationMethod.DUPLICATE,
            ),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
    });

    // Develop refused it: the plain name and the unique one were both found, and the record of
    // the second one was not read, so the run said this Work created neither.
    it('reuses the unique-name website this Work made and recorded when its target names the plain name', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website'), repository('tools-website-0f1e2d3')],
            identity: { id: '777', fullName: `${ORG}/tools-website-0f1e2d3` },
            commits: [OWN_COMMIT],
        });
        const work = managedWork({
            websiteRepositoryFullName: `${ORG}/tools-website-0f1e2d3`,
            websiteRepositoryId: '777',
        });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(gitFacade.getRepositoryIdentity).toHaveBeenCalledWith(
            ORG,
            'tools-website-0f1e2d3',
            expect.objectContaining({ workId: WORK_ID }),
        );
        expect(works.update).toHaveBeenCalledWith(
            WORK_ID,
            expect.objectContaining({
                websiteRepositoryFullName: `${ORG}/tools-website-0f1e2d3`,
                websiteRepositoryId: '777',
                sourceRepository: expect.objectContaining({
                    relatedRepositories: expect.objectContaining({
                        website: { owner: ORG, repo: 'tools-website-0f1e2d3' },
                    }),
                }),
            }),
        );
        // It already holds branches, so nothing is pushed over them.
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.addMissingFromTemplate).toHaveBeenCalledTimes(1);
    });

    it('still refuses when GitHub answers another id for the unique name than the one recorded', async () => {
        const { service, gitFacade, works } = harness({
            created: [repository('tools-website'), repository('tools-website-0f1e2d3')],
            identity: { id: '888', fullName: `${ORG}/tools-website-0f1e2d3` },
            commits: [OWN_COMMIT],
        });
        const work = managedWork({
            websiteRepositoryFullName: `${ORG}/tools-website-0f1e2d3`,
            websiteRepositoryId: '777',
        });

        await expect(
            service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
    });

    it('reuses the website of a Work from before the record when it holds a commit of the template', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
        });

        await service.initialize(managedWork(), user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(gitFacade.listFileCommits).toHaveBeenCalledWith(
            ORG,
            'tools-website',
            'package.json',
            expect.objectContaining({ workId: WORK_ID }),
            10,
        );
        expect(gitFacade.getCommitShaForRef).toHaveBeenCalledWith(
            'ever-works',
            'directory-web-template',
            TEMPLATE_COMMIT,
            expect.anything(),
        );
        // Reused, not refused; it already holds branches, so nothing is pushed over them.
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.addMissingFromTemplate).toHaveBeenCalledTimes(1);
        // Reused, but nothing recorded: the Work delete will keep it.
        expect(works.update).not.toHaveBeenCalled();
    });

    it('reuses it for a Work from before the record whose earlier run finished, with no sign', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
            commits: [OWN_COMMIT],
            finishedRun: true,
        });

        await service.initialize(managedWork(), user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(works.hasFinishedGeneration).toHaveBeenCalledWith(
            WORK_ID,
            new Date('2026-12-09T03:00:00.000Z'),
        );
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.addMissingFromTemplate).toHaveBeenCalledTimes(1);
    });

    it('takes an empty found repository', async () => {
        const { service, gitFacade } = harness({
            created: [{ ...repository('tools-website'), empty: true }],
            commits: [OWN_COMMIT],
        });

        await service.initialize(
            managedWork({ imported: false }),
            user,
            WebsiteRepositoryCreationMethod.DUPLICATE,
        );

        expect(gitFacade.listFileCommits).not.toHaveBeenCalled();
        expect(gitFacade.push).toHaveBeenCalledTimes(1);
    });

    it('takes a found repository that holds only the README GitHub wrote when it made it', async () => {
        const { service, gitFacade } = harness({
            created: [repository('tools-website')],
            commits: [OWN_COMMIT],
        });
        gitFacade.getLatestCommit.mockResolvedValue({
            sha: 'abc',
            message: 'Initial commit',
            author: { name: 'Alice', email: 'alice@example.test' },
            date: '2026-12-01T00:00:00Z',
        });
        gitFacade.getRepositoryTree.mockResolvedValue({
            entries: [{ path: 'README.md', type: 'blob' }],
            truncated: false,
        });

        await service.initialize(
            managedWork({ imported: false }),
            user,
            WebsiteRepositoryCreationMethod.DUPLICATE,
        );

        expect(gitFacade.push).toHaveBeenCalledTimes(1);
    });

    // Develop reused any found repository no other Work named, and force-pushed the template
    // over somebody's own repository that only had the website's name.
    it('gives an imported Work its own name instead of a repository that only shares the name', async () => {
        const { service, gitFacade, works } = harness({
            created: [repository('tools-website'), repository('tools-website-0f1e2d3', '777')],
            commits: [OWN_COMMIT],
        });
        const work = managedWork();

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(work.getWebsiteRepo()).toBe('tools-website-0f1e2d3');
        expect(works.update).toHaveBeenCalledWith(
            WORK_ID,
            expect.objectContaining({ websiteRepositoryId: '777' }),
        );
        expect(gitFacade.replaceRemote).toHaveBeenCalledWith(
            'github',
            '/tmp/template',
            'origin',
            `https://github.com/${ORG}/tools-website-0f1e2d3.git`,
        );
        expect(gitFacade.push).toHaveBeenCalledTimes(1);
    });

    it('refuses a repository that only shares the name for a Work made in the app, naming both ways out', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
            commits: [OWN_COMMIT],
        });

        await expect(
            service.initialize(
                managedWork({ imported: false }),
                user,
                WebsiteRepositoryCreationMethod.DUPLICATE,
            ),
        ).rejects.toMatchObject({
            response: {
                code: 'website_repository_not_owned',
                message: expect.stringContaining(
                    `Website repository ${ORG}/tools-website already exists and holds nothing made for this Work`,
                ),
            },
        });
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(gitFacade.replaceRemote).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.syncFromTemplate).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
    });

    it.each([
        ['a rate limit', 429],
        ['a server error', 500],
        ['a refusal', 403],
    ])(
        'stops before anything is written when the check gets %s, and says it can be tried again',
        async (_label, status) => {
            const { service, gitFacade, works } = harness({
                created: [repository('tools-website')],
                commits: Object.assign(new Error('GitHub answered badly'), { status }),
            });

            await expect(
                service.initialize(managedWork(), user, WebsiteRepositoryCreationMethod.DUPLICATE),
            ).rejects.toMatchObject({
                response: {
                    code: 'website_repository_check_failed',
                    message: `Whether website repository ${ORG}/tools-website belongs to this Work could not be checked (HTTP ${status}), so nothing was written to it. Run it again in a few minutes.`,
                },
            });
            // Neither "missing" (a new repository) nor "free" (a push into it).
            expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
            expect(gitFacade.push).not.toHaveBeenCalled();
            expect(works.update).not.toHaveBeenCalled();
        },
    );

    it('a create that answers no repository decides nothing, records nothing and pushes nothing', async () => {
        const { service, gitFacade, works } = harness({ created: [null] });

        await expect(
            service.initialize(
                managedWork({ websiteRepositoryFullName: `${ORG}/tools-website` }),
                user,
                WebsiteRepositoryCreationMethod.DUPLICATE,
            ),
        ).rejects.toThrow(`Website repository ${ORG}/tools-website was not created`);
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(works.findOtherWebsiteWorks).not.toHaveBeenCalled();
        expect(gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });
});
