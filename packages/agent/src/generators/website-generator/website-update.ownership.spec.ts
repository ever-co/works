import { WebsiteUpdateService } from './website-update.service';
import type { WebsiteTemplateConfig } from './config/website-template.config';

/**
 * The template update writes only to the Work's own website repository, as the website create
 * decides it (`decideExistingWebsiteRepository`): Update Repository, the hourly update, the
 * template switch and the deploy all reach the repository through `updateRepository`, so a
 * repository the create refused is refused here too, before anything is cloned or pushed.
 *
 * Every name below is invented.
 */

const ORG = 'mara-lind';
const WORK_ID = '7b1c2d3e-0000-4000-8000-000000000001';
const TEMPLATE_COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const OWN_COMMIT = 'f0e1d2c3b4a5968778695a4b3c2d1e0f12345678';
/** A commit of the template the website had before a switch. */
const PREVIOUS_TEMPLATE_COMMIT = '9a8b7c6d5e4f30211203f4e5d6c7b8a912345678';

const template: WebsiteTemplateConfig = {
    id: 'classic',
    name: 'Classic',
    description: 'desc',
    owner: 'ever-works',
    repo: 'directory-web-template',
    branch: 'main',
    syncBranches: ['main', 'stage', 'develop'],
    betaBranch: null,
};

interface Setup {
    readonly record?: { fullName: string; id: string };
    readonly identity?: { id: string; fullName: string } | null;
    readonly commits?: readonly { sha: string; message: string }[] | Error;
    readonly finishedRun?: boolean;
    readonly otherWorks?: readonly string[];
    /** Other Works whose website the repository is; by default the `otherWorks`, of this account. */
    readonly otherWebsites?: readonly { id: string; userId: string; recordedId: string | null }[];
}

function harness(setup: Setup = {}) {
    const gitFacade = {
        repositoryExists: jest.fn().mockResolvedValue(true),
        getRepositoryIdentity: jest.fn().mockResolvedValue(setup.identity ?? null),
        listBranches: jest.fn().mockResolvedValue([{ name: 'main' }, { name: 'stage' }]),
        getLatestCommit: jest.fn().mockResolvedValue({ sha: OWN_COMMIT, message: 'Add my notes' }),
        getRepositoryTree: jest.fn(),
        listFileCommits: jest.fn(async () => {
            if (setup.commits instanceof Error) {
                throw setup.commits;
            }
            return setup.commits ?? [{ sha: OWN_COMMIT, message: 'Add my notes' }];
        }),
        // Each template knows its own commits only.
        getCommitShaForRef: jest.fn(async (_owner: string, repo: string, ref: string) => {
            const ofTemplate = repo === template.repo && ref === TEMPLATE_COMMIT;
            const ofPrevious = repo === 'blog-template' && ref === PREVIOUS_TEMPLATE_COMMIT;
            if (ofTemplate || ofPrevious) {
                return ref;
            }
            return null;
        }),
        cloneOrPull: jest.fn().mockRejectedValue(new Error('clone reached')),
        removeLocalDir: jest.fn().mockResolvedValue(undefined),
        push: jest.fn(),
        updateRepository: jest.fn(),
    };
    const branchSyncService = { syncFromTemplate: jest.fn() };
    const resolver = {
        resolveForWork: jest.fn().mockResolvedValue(template),
        resolve: jest.fn(async (id: string) => {
            if (id !== 'blog') {
                throw new Error(`Website template "${id}" is unavailable or inactive.`);
            }
            return { ...template, id: 'blog', repo: 'blog-template' };
        }),
    };
    const works = {
        findOtherWorksResolvingToRepository: jest.fn().mockResolvedValue(setup.otherWorks ?? []),
        findOtherWebsiteWorks: jest.fn().mockResolvedValue(
            setup.otherWebsites ??
                (setup.otherWorks ?? []).map((id) => ({
                    id,
                    userId: 'user-1',
                    recordedId: null,
                })),
        ),
        hasFinishedGeneration: jest.fn().mockResolvedValue(setup.finishedRun ?? false),
    };
    const service = new WebsiteUpdateService(
        gitFacade as any,
        branchSyncService as any,
        resolver as any,
        undefined,
        works as any,
    );
    const work = {
        id: WORK_ID,
        userId: 'user-1',
        user: { id: 'user-1', username: 'mara' },
        gitProvider: 'github',
        websiteRepositoryFullName: setup.record?.fullName ?? null,
        websiteRepositoryId: setup.record?.id ?? null,
        getRepoOwner: jest.fn().mockReturnValue(ORG),
        getWebsiteRepo: jest.fn().mockReturnValue('bakery-website'),
        resolveCommitter: jest
            .fn()
            .mockReturnValue({ name: 'Mara Lind', email: 'mara@example.com' }),
    };
    return { service, gitFacade, branchSyncService, works, work };
}

const user = { id: 'user-1' } as any;

// A deploy that GitHub answers with "workflow not found" changes the default branch and then commits.
describe("WebsiteUpdateService.makeTemplateBranchDefault, the Work's own website repository", () => {
    it('refuses the website of another Work, and leaves its default branch alone', async () => {
        const { service, gitFacade, work } = harness({
            otherWorks: ['22222222-0000-4000-8000-000000000002'],
            commits: [{ sha: TEMPLATE_COMMIT, message: 'Initial template' }],
        });

        await expect(service.makeTemplateBranchDefault(work as any)).rejects.toMatchObject({
            response: { code: 'website_repository_shared' },
        });
        expect(gitFacade.updateRepository).not.toHaveBeenCalled();
    });

    it("sets the template's branch on the website of this Work", async () => {
        const { service, gitFacade, work } = harness({ finishedRun: true });

        await service.makeTemplateBranchDefault(work as any);

        expect(gitFacade.updateRepository).toHaveBeenCalledWith(
            ORG,
            'bakery-website',
            { defaultBranch: 'main' },
            { userId: 'user-1', providerId: 'github', workId: WORK_ID },
        );
    });
});

describe("WebsiteUpdateService.updateRepository, the Work's own website repository", () => {
    // Develop checked only that the repository exists, then replaced its branches: a repository
    // the website create had just refused was still overwritten by Update Repository.
    it("refuses a repository that only shares the website's name, before anything is written", async () => {
        const { service, gitFacade, branchSyncService, work } = harness();

        await expect(service.updateRepository(work as any, user)).rejects.toMatchObject({
            response: {
                code: 'website_repository_taken',
                repository: `${ORG}/bakery-website`,
                message: `Website repository ${ORG}/bakery-website already exists and holds nothing made for this Work, so nothing was written to it. Rename or move that repository on GitHub, or create this Work again under another name, then run it again.`,
            },
        });

        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(gitFacade.updateRepository).not.toHaveBeenCalled();
        expect(branchSyncService.syncFromTemplate).not.toHaveBeenCalled();
    });

    it('refuses the website of another Work, and says what to do', async () => {
        const { service, gitFacade, work } = harness({
            otherWorks: ['22222222-0000-4000-8000-000000000002'],
            commits: [{ sha: TEMPLATE_COMMIT, message: 'Initial template' }],
        });

        await expect(service.updateRepository(work as any, user)).rejects.toMatchObject({
            response: {
                code: 'website_repository_shared',
                repository: `${ORG}/bakery-website`,
                message: `Website repository ${ORG}/bakery-website is also the website of another Work, so nothing was written to it. Delete the other Work if it is yours, or create this Work again under another name, then run it again.`,
            },
        });
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
    });

    // Every other Work naming the repository stopped the update, one that only read it too.
    it('goes on to the update when another Work only reads the website repository', async () => {
        const { service, gitFacade, work } = harness({
            otherWorks: ['22222222-0000-4000-8000-000000000002'],
            otherWebsites: [],
            commits: [{ sha: TEMPLATE_COMMIT, message: 'Initial template' }],
        });

        await expect(service.updateRepository(work as any, user)).rejects.toThrow(
            'All update methods failed',
        );
        expect(gitFacade.cloneOrPull).toHaveBeenCalled();
    });

    it('stops when GitHub does not answer the check, and says to try again', async () => {
        const { service, gitFacade, work } = harness({
            commits: Object.assign(new Error('API rate limit exceeded'), { status: 429 }),
        });

        await expect(service.updateRepository(work as any, user)).rejects.toMatchObject({
            response: {
                code: 'website_repository_check_failed',
                message: `Whether website repository ${ORG}/bakery-website belongs to this Work could not be checked (HTTP 429), so nothing was written to it. Run it again in a few minutes.`,
            },
        });
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
    });

    it.each([
        [
            'the repository this Work created and recorded',
            {
                record: { fullName: `${ORG}/bakery-website`, id: '987654321' },
                identity: { id: '987654321', fullName: `${ORG}/bakery-website` },
            },
        ],
        [
            'a website holding a commit of the template',
            { commits: [{ sha: TEMPLATE_COMMIT, message: 'Initial template' }] },
        ],
        [
            'a website holding a template update commit',
            { commits: [{ sha: OWN_COMMIT, message: 'Update website from template (main)' }] },
        ],
        ['the website of a Work whose earlier run finished', { finishedRun: true }],
        [
            'the website this Work created that the person renamed on GitHub',
            {
                record: { fullName: `${ORG}/bakery-website`, id: '987654321' },
                identity: { id: '987654321', fullName: `${ORG}/bakery` },
            },
        ],
        [
            'the new website a run made after the refused repository was renamed away',
            {
                record: { fullName: `${ORG}/bakery-website`, id: '777' },
                identity: { id: '777', fullName: `${ORG}/bakery-website` },
            },
        ],
    ])('goes on to the update for %s', async (_case, setup: Setup) => {
        const { service, gitFacade, work } = harness(setup);

        await expect(service.updateRepository(work as any, user)).rejects.toThrow(
            'All update methods failed',
        );

        expect(gitFacade.cloneOrPull).toHaveBeenCalled();
    });

    it('refuses the repository when GitHub answers another id than the one this Work recorded', async () => {
        const { service, gitFacade, work } = harness({
            record: { fullName: `${ORG}/bakery-website`, id: '987654321' },
            identity: { id: '123456789', fullName: `${ORG}/bakery-website` },
            commits: [{ sha: TEMPLATE_COMMIT, message: 'Initial template' }],
        });

        await expect(service.updateRepository(work as any, user)).rejects.toMatchObject({
            response: { code: 'website_repository_not_owned' },
        });
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
    });

    describe('a template switch', () => {
        const switchedFrom = (fromTemplateId: string, lastCommit: string | null = null) => ({
            switchedFrom: { fromTemplateId, lastCommit },
        });

        // The switch sets the new template first, so only its signs were looked for: a website
        // from before the record, made from the template it leaves, was refused.
        it('goes on for a website holding a commit of the template it leaves', async () => {
            const { service, gitFacade, work } = harness({
                commits: [{ sha: PREVIOUS_TEMPLATE_COMMIT, message: 'Initial template' }],
            });

            await expect(
                service.updateRepository(work as any, user, switchedFrom('blog')),
            ).rejects.toThrow('All update methods failed');
            expect(gitFacade.cloneOrPull).toHaveBeenCalled();
        });

        it('goes on for a website a template update was applied to before the switch', async () => {
            const { service, gitFacade, work } = harness();

            await expect(
                service.updateRepository(work as any, user, switchedFrom('blog', TEMPLATE_COMMIT)),
            ).rejects.toThrow('All update methods failed');
            expect(gitFacade.cloneOrPull).toHaveBeenCalled();
        });

        it('looks only for the new template when the one it leaves can no longer be read', async () => {
            const { service, gitFacade, work } = harness({
                commits: [{ sha: PREVIOUS_TEMPLATE_COMMIT, message: 'Initial template' }],
            });

            await expect(
                service.updateRepository(work as any, user, switchedFrom('retired-template')),
            ).rejects.toMatchObject({ response: { code: 'website_repository_taken' } });
            expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        });

        it('does not take a commit of another template without a switch', async () => {
            const { service, gitFacade, work } = harness({
                commits: [{ sha: PREVIOUS_TEMPLATE_COMMIT, message: 'Initial template' }],
            });

            await expect(service.updateRepository(work as any, user)).rejects.toMatchObject({
                response: { code: 'website_repository_taken' },
            });
            expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        });
    });
});
