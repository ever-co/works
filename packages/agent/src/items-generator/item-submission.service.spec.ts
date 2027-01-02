// Hoisted module mocks. The data-repository factory wraps `fs-extra` +
// `isomorphic-git` under the hood, so any spec that exercises
// `ItemSubmissionService` MUST stub it before the SUT import — otherwise
// the import graph pulls real disk + git operations into Jest.
jest.mock('../generators/data-generator/data-repository', () => {
    return {
        DataRepository: {
            create: jest.fn(),
        },
    };
});

import { ItemSubmissionService } from './item-submission.service';
import { DataRepository } from '../generators/data-generator/data-repository';

const dataRepoCreateMock = DataRepository.create as jest.Mock;

interface UserLike {
    id: string;
    username?: string;
    email?: string;
}

interface WorkLike {
    id: string;
    slug: string;
    user: UserLike;
    gitProvider: string;
    getDataRepo: jest.Mock<string, []>;
    getRepoOwner: jest.Mock<string, [string?]>;
    resolveCommitter: jest.Mock<{ name: string; email: string }, [UserLike]>;
}

function makeWork(overrides: Partial<WorkLike> = {}): WorkLike {
    return {
        id: 'work-1',
        slug: 'best-tools',
        user: { id: 'owner-1', username: 'octocat', email: 'octo@example.com' },
        gitProvider: 'github',
        getDataRepo: jest.fn().mockReturnValue('best-tools-data'),
        getRepoOwner: jest.fn().mockReturnValue('acme'),
        resolveCommitter: jest.fn().mockReturnValue({
            name: 'Octocat',
            email: 'octo@example.com',
        }),
        ...overrides,
    };
}

function makeUser(overrides: Partial<UserLike> = {}): UserLike {
    return {
        id: 'submitter-1',
        username: 'submitter',
        email: 'submitter@example.com',
        ...overrides,
    };
}

/** The push refusal of isomorphic-git when somebody pushed after the pull. */
function refusedPush() {
    return new Error(
        'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
    );
}

/** Git calls that move HEAD as git does: a commit, a pull and a reset each set it. */
function headMovingGit(push: jest.Mock) {
    let head = 'sha-before';
    let commits = 0;
    return {
        push,
        resolveRef: jest.fn(async () => head),
        commit: jest.fn(async () => {
            commits += 1;
            head = `sha-item-${commits}`;
            return head;
        }),
        pull: jest.fn(async () => {
            head = 'sha-pulled';
        }),
        resetBranchTo: jest.fn(
            async (_provider: string, _dir: string, _branch: string, sha: string) => {
                head = sha;
            },
        ),
    };
}

function makeGitFacade(overrides: Record<string, jest.Mock> = {}) {
    return {
        cloneOrPull: jest.fn().mockResolvedValue('/tmp/work-1/data'),
        getMainBranch: jest.fn().mockResolvedValue('main'),
        switchBranch: jest.fn(async (_p: string, _d: string, branch: string) => branch),
        add: jest.fn().mockResolvedValue(undefined),
        addAll: jest.fn().mockResolvedValue(undefined),
        commit: jest.fn().mockResolvedValue('sha-1'),
        push: jest.fn().mockResolvedValue(undefined),
        pull: jest.fn().mockResolvedValue(undefined),
        resolveRef: jest.fn().mockResolvedValue('sha-0'),
        getCurrentBranch: jest.fn().mockResolvedValue('main'),
        resetBranchTo: jest.fn().mockResolvedValue(undefined),
        isInHistoryOf: jest.fn().mockResolvedValue(null),
        removeLocalDir: jest.fn().mockResolvedValue(undefined),
        createPullRequest: jest.fn().mockResolvedValue({
            number: 7,
            url: 'https://github.com/acme/best-tools-data/pull/7',
        }),
        ...overrides,
    };
}

function makeScreenshotFacade(
    overrides: Partial<{ isAvailable: jest.Mock; capture: jest.Mock }> = {},
) {
    return {
        isAvailable: jest.fn().mockReturnValue(false),
        capture: jest.fn(),
        ...overrides,
    };
}

function makeDataRepoMock(
    overrides: Partial<{
        getConfig: jest.Mock;
        createItemDir: jest.Mock;
        writeNewItem: jest.Mock;
        writeItem: jest.Mock;
        writeItemMarkdown: jest.Mock;
        itemExists: jest.Mock;
        getItem: jest.Mock;
        removeItem: jest.Mock;
        updateItemMetadata: jest.Mock;
    }> = {},
) {
    return {
        getConfig: jest.fn().mockResolvedValue({ autoapproval: false }),
        createItemDir: jest.fn().mockResolvedValue(undefined),
        writeNewItem: jest.fn().mockResolvedValue(true),
        writeItem: jest.fn().mockResolvedValue(undefined),
        writeItemMarkdown: jest.fn().mockResolvedValue(undefined),
        getItemFolder: jest.fn((slug: string) => `data/${slug}`),
        itemExists: jest.fn().mockResolvedValue(true),
        getItem: jest.fn(),
        getMarkdown: jest.fn().mockResolvedValue(undefined),
        removeItem: jest.fn().mockResolvedValue(true),
        updateItemMetadata: jest.fn(),
        ...overrides,
    };
}

function makeService(gitFacade = makeGitFacade(), screenshotFacade = makeScreenshotFacade()) {
    const service = new ItemSubmissionService(gitFacade as any, screenshotFacade as any);
    return { service, gitFacade, screenshotFacade };
}

describe('ItemSubmissionService', () => {
    beforeEach(() => {
        dataRepoCreateMock.mockReset();
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-05-08T12:00:00Z'));
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    describe('submitItem', () => {
        it('clones using work-owner credentials but writes the submitter as the committer', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const work = makeWork();
            const submitter = makeUser({ id: 'submitter-1' });
            const { service, gitFacade } = makeService();

            await service.submitItem(
                work as any,
                submitter as any,
                {
                    name: 'Tool A',
                    description: 'A tool',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            // Clone should use the WORK OWNER's userId, NOT the submitter's.
            expect(gitFacade.cloneOrPull).toHaveBeenCalledWith(
                {
                    owner: 'acme',
                    repo: 'best-tools-data',
                    committer: { name: 'Octocat', email: 'octo@example.com' },
                },
                {
                    userId: 'owner-1',
                    providerId: 'github',
                    workId: 'work-1',
                },
            );
            // resolveCommitter is called with the SUBMITTER for clone-time committer
            // AND for the actual git commit author later.
            expect(work.resolveCommitter).toHaveBeenCalledWith(submitter);
        });

        it('creates a PR by default when neither pay_and_publish_now nor autoapproval is set', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockResolvedValue({ autoapproval: false }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            // A new branch is created when shouldCreatePR is true.
            expect(gitFacade.switchBranch).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                expect.stringMatching(/^item-tool-a-\d+$/),
                true,
            );
            expect(gitFacade.createPullRequest).toHaveBeenCalled();
            expect(result.status).toBe('success');
            expect(result.pr_number).toBe(7);
            expect(result.auto_merged).toBe(false);
            expect(result.direct_commit).toBeUndefined();
        });

        it('commits directly to main when pay_and_publish_now is true', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    pay_and_publish_now: true,
                } as any,
            );

            // Direct-commit path: switch to main, NOT a feature branch.
            expect(gitFacade.switchBranch).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'main',
            );
            expect(gitFacade.createPullRequest).not.toHaveBeenCalled();
            expect(result.status).toBe('success');
            expect(result.direct_commit).toBe(true);
            expect(result.message).toContain('committed directly to main');
            expect(result.pr_number).toBeUndefined();
        });

        describe('when the push to main is refused', () => {
            const DIRECT_DTO = {
                name: 'Tool A',
                description: 'desc',
                source_url: 'https://example.com',
                category: 'AI',
                pay_and_publish_now: true,
            };
            const refused = () =>
                new Error(
                    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
                );

            it('takes the commit back, pulls and pushes once more', async () => {
                const dataRepo = makeDataRepoMock();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refused()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    DIRECT_DTO as any,
                );

                expect(gitFacade.resetBranchTo).toHaveBeenCalledTimes(1);
                expect(gitFacade.resetBranchTo).toHaveBeenCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'main',
                    'sha-before',
                    ['data/tool-a'],
                );
                expect(gitFacade.pull).toHaveBeenCalledTimes(1);
                expect(gitFacade.commit).toHaveBeenCalledTimes(2);
                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(dataRepo.writeItem).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('success');
                expect(result.direct_commit).toBe(true);
            });

            /** A data repository whose settings reading wrote the default file, which `isThere` tells. */
            function dataRepoWritingSettings(isThere: boolean) {
                return Object.assign(makeDataRepoMock(), {
                    wroteDefaultConfig: true,
                    getConfigFile: jest.fn(() => '.works/works.yml'),
                    hasConfigFile: jest.fn().mockResolvedValue(isThere),
                    ensureDefaultConfig: jest.fn().mockResolvedValue({ autoapproval: true }),
                });
            }

            it('writes the default settings again on the second try when the take back removed them', async () => {
                const dataRepo = dataRepoWritingSettings(false);
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refused()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    DIRECT_DTO as any,
                );

                expect(result.status).toBe('success');
                expect(dataRepo.ensureDefaultConfig).toHaveBeenCalledTimes(1);
                expect(gitFacade.add).toHaveBeenLastCalledWith('github', '/tmp/work-1/data', [
                    '.works/works.yml',
                    'data/tool-a',
                ]);
            });

            it('leaves settings somebody else wrote before the second try out of the item', async () => {
                const dataRepo = dataRepoWritingSettings(true);
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(jest.fn().mockRejectedValue(refused())),
                );
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    DIRECT_DTO as any,
                );

                expect(result.status).toBe('error');
                expect(dataRepo.ensureDefaultConfig).not.toHaveBeenCalled();
                expect(gitFacade.add).toHaveBeenLastCalledWith('github', '/tmp/work-1/data', [
                    'data/tool-a',
                ]);
                expect(gitFacade.resetBranchTo).toHaveBeenLastCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'main',
                    'sha-pulled',
                    ['data/tool-a'],
                );
            });

            it('leaves no commit behind when the second push is refused too', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const gitFacade = makeGitFacade(
                    headMovingGit(jest.fn().mockRejectedValue(refused())),
                );
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    DIRECT_DTO as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(gitFacade.resetBranchTo).toHaveBeenLastCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'main',
                    'sha-pulled',
                    ['data/tool-a'],
                );
                expect(result.status).toBe('error');
            });

            it('takes the commit back without trying again when the push fails for another reason', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    DIRECT_DTO as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(gitFacade.pull).not.toHaveBeenCalled();
                expect(gitFacade.resetBranchTo).toHaveBeenCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'main',
                    'sha-before',
                    ['data/tool-a'],
                );
                expect(result.status).toBe('error');
                expect(result.message).toBe('HTTP Error: 403 Forbidden');
            });

            it('keeps the pull request mode as it was', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValue(refused()),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    { ...DIRECT_DTO, pay_and_publish_now: false } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(result.status).toBe('error');
            });
        });

        describe('in the shared copy of the data repository, one item call of the Work at a time', () => {
            const PUBLISHED_NOW = {
                name: 'Tool A',
                description: 'desc',
                source_url: 'https://example.com',
                category: 'AI',
                pay_and_publish_now: true,
            };
            const refused = () =>
                new Error(
                    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
                );

            it('publishes an item straight away from the shared copy, with no copy of its own', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const { service, gitFacade } = makeService();

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                const [[clone]] = gitFacade.cloneOrPull.mock.calls;
                expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
                expect(clone.checkoutKey).toBeUndefined();
                expect(gitFacade.removeLocalDir).not.toHaveBeenCalled();
                expect(result.status).toBe('success');
            });

            it('opens a pull request from the shared copy, which the README step switches to its branch', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const { service, gitFacade } = makeService();

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    { ...PUBLISHED_NOW, pay_and_publish_now: false } as any,
                );

                const [[clone]] = gitFacade.cloneOrPull.mock.calls;
                expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
                expect(clone.checkoutKey).toBeUndefined();
                expect(result.pr_number).toBe(7);
                expect(gitFacade.removeLocalDir).not.toHaveBeenCalled();
            });

            it('pulls for a second item of the Work only once the first one is pushed', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                let pushed: () => void = () => undefined;
                const firstPush = new Promise<void>((resolve) => {
                    pushed = resolve;
                });
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockReturnValueOnce(firstPush).mockResolvedValue(undefined),
                });
                const { service } = makeService(gitFacade);

                const first = service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );
                const second = service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    { ...PUBLISHED_NOW, name: 'Tool B' } as any,
                );
                await jest.advanceTimersByTimeAsync(20);

                expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
                pushed();
                await expect(first).resolves.toMatchObject({ status: 'success' });
                await expect(second).resolves.toMatchObject({ status: 'success' });
                expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(2);
            });

            it('leaves a commit made after the item where it is when it cannot tell what it holds', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValue(refused()),
                    resolveRef: jest
                        .fn()
                        .mockResolvedValueOnce('sha-before')
                        .mockResolvedValue('sha-of-a-generation'),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(gitFacade.pull).not.toHaveBeenCalled();
                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(result.status).toBe('error');
            });

            it('pushes the item again, as it is, when somebody committed on top of it in the copy', async () => {
                const dataRepo = makeDataRepoMock();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValueOnce(refused()).mockResolvedValue(undefined),
                    resolveRef: jest
                        .fn()
                        .mockResolvedValueOnce('sha-before')
                        .mockResolvedValue('sha-of-a-generation'),
                    isInHistoryOf: jest.fn().mockResolvedValue(true),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                expect(gitFacade.isInHistoryOf).toHaveBeenCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'sha-1',
                    'sha-of-a-generation',
                );
                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(gitFacade.pull).toHaveBeenCalledTimes(1);
                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(dataRepo.writeItem).toHaveBeenCalledTimes(1);
                expect(result.status).toBe('success');
            });

            it('gives the error when a commit somebody built on is refused once more', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValue(refused()),
                    resolveRef: jest
                        .fn()
                        .mockResolvedValueOnce('sha-before')
                        .mockResolvedValue('sha-of-a-generation'),
                    isInHistoryOf: jest.fn().mockResolvedValue(true),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('error');
            });

            it('writes the item again when the copy no longer holds its refused commit', async () => {
                const dataRepo = makeDataRepoMock();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValueOnce(refused()).mockResolvedValue(undefined),
                    resolveRef: jest
                        .fn()
                        .mockResolvedValueOnce('sha-before')
                        .mockResolvedValue('sha-of-a-new-clone'),
                    isInHistoryOf: jest.fn().mockResolvedValue(false),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(gitFacade.pull).toHaveBeenCalledTimes(1);
                expect(dataRepo.writeItem).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('success');
            });

            it('clones a repository without a commit again when the first push to it is refused', async () => {
                const created = [makeDataRepoMock(), makeDataRepoMock()];
                dataRepoCreateMock
                    .mockResolvedValueOnce(created[0])
                    .mockResolvedValueOnce(created[0])
                    .mockResolvedValue(created[1]);
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValueOnce(refused()).mockResolvedValue(undefined),
                    resolveRef: jest
                        .fn()
                        .mockResolvedValueOnce(null)
                        .mockResolvedValue('sha-pulled'),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                expect(gitFacade.removeLocalDir).toHaveBeenCalledWith(
                    'github',
                    'acme',
                    'best-tools-data',
                );
                expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(2);
                expect(gitFacade.pull).not.toHaveBeenCalled();
                expect(created[1].writeItem).toHaveBeenCalledTimes(1);
                expect(result.status).toBe('success');
            });

            it('drops the copy of a repository without a commit when its first push fails for good', async () => {
                dataRepoCreateMock.mockResolvedValue(makeDataRepoMock());
                const gitFacade = makeGitFacade({
                    push: jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
                    resolveRef: jest.fn().mockResolvedValue(null),
                });
                const { service } = makeService(gitFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    PUBLISHED_NOW as any,
                );

                expect(gitFacade.removeLocalDir).toHaveBeenCalledTimes(1);
                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(result.status).toBe('error');
            });
        });

        it('commits directly to main when config.autoapproval is true', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockResolvedValue({ autoapproval: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(gitFacade.createPullRequest).not.toHaveBeenCalled();
            expect(result.direct_commit).toBe(true);
        });

        it('forces PR mode when create_pull_request is true (overrides autoapproval AND pay_and_publish_now)', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockResolvedValue({ autoapproval: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    pay_and_publish_now: true,
                    create_pull_request: true,
                } as any,
            );

            // Even though autoapproval AND pay_and_publish_now are true,
            // an explicit create_pull_request:true wins.
            expect(gitFacade.createPullRequest).toHaveBeenCalledTimes(1);
            expect(result.direct_commit).toBeUndefined();
            expect(result.pr_number).toBe(7);
        });

        it('treats getConfig() rejection as null (default branch: PR)', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockRejectedValue(new Error('config missing')),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            // No autoapproval available → falls back to PR mode.
            expect(gitFacade.createPullRequest).toHaveBeenCalled();
            expect(result.status).toBe('success');
        });

        it('uses categories[] when provided, falling back to category when categories is empty', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    categories: ['AI', 'Dev'],
                    category: 'Ignored',
                } as any,
            );

            expect(dataRepo.writeItem).toHaveBeenCalledWith(
                expect.objectContaining({ category: ['AI', 'Dev'] }),
            );
        });

        it('falls back to single category string when categories is an empty array', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    categories: [],
                    category: 'AI',
                } as any,
            );

            expect(dataRepo.writeItem).toHaveBeenCalledWith(
                expect.objectContaining({ category: 'AI' }),
            );
        });

        it('uses provided slug when set, otherwise slugifies name', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'A Cool Tool!',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(dataRepo.writeItem).toHaveBeenCalledWith(
                expect.objectContaining({ slug: 'a-cool-tool' }),
            );
        });

        it('passes through caller-supplied slug verbatim', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Anything',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    slug: 'my-explicit-slug',
                } as any,
            );

            expect(dataRepo.writeItem).toHaveBeenCalledWith(
                expect.objectContaining({ slug: 'my-explicit-slug' }),
            );
        });

        it('captures a screenshot when screenshotFacade.isAvailable() is true and prepends to images', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const captureMock = jest.fn().mockResolvedValue({
                success: true,
                cacheUrl: 'https://cache.example.com/abc.png',
            });
            const screenshotFacade = makeScreenshotFacade({
                isAvailable: jest.fn().mockReturnValue(true),
                capture: captureMock,
            });
            const { service } = makeService(undefined, screenshotFacade);

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    images: ['https://existing.png'],
                } as any,
            );

            expect(captureMock).toHaveBeenCalledWith(
                {
                    url: 'https://example.com',
                    blockAds: true,
                    blockCookieBanners: true,
                    cache: true,
                },
                { userId: 'owner-1', workId: 'work-1' },
            );
            // Screenshot URL is PREPENDED — not appended.
            expect(dataRepo.writeItem).toHaveBeenCalledWith(
                expect.objectContaining({
                    images: ['https://cache.example.com/abc.png', 'https://existing.png'],
                }),
            );
        });

        it('does not duplicate the screenshot URL when images[] already contains it', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const screenshotFacade = makeScreenshotFacade({
                isAvailable: jest.fn().mockReturnValue(true),
                capture: jest.fn().mockResolvedValue({
                    success: true,
                    cacheUrl: 'https://cache.example.com/abc.png',
                }),
            });
            const { service } = makeService(undefined, screenshotFacade);

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    images: ['https://cache.example.com/abc.png', 'https://other.png'],
                } as any,
            );

            const written = dataRepo.writeItem.mock.calls[0][0] as { images: string[] };
            expect(written.images).toEqual([
                'https://cache.example.com/abc.png',
                'https://other.png',
            ]);
        });

        it('skips screenshot capture when isAvailable() returns false', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const captureMock = jest.fn();
            const screenshotFacade = makeScreenshotFacade({
                isAvailable: jest.fn().mockReturnValue(false),
                capture: captureMock,
            });
            const { service } = makeService(undefined, screenshotFacade);

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(captureMock).not.toHaveBeenCalled();
        });

        /**
         * Platform demo mode (R41): screenshots are off on a demo, whatever screenshot
         * provider is installed. A submission there behaves exactly as with no provider:
         * no capture, the visitor's images kept as sent, and the submission succeeds.
         */
        describe('on a demo instance (DEMO=true)', () => {
            let savedDemo: string | undefined;
            beforeEach(() => {
                savedDemo = process.env.DEMO;
                process.env.DEMO = 'true';
            });
            afterEach(() => {
                if (savedDemo === undefined) delete process.env.DEMO;
                else process.env.DEMO = savedDemo;
            });

            it('skips the capture even with a provider available, and the submission succeeds', async () => {
                const dataRepo = makeDataRepoMock();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const captureMock = jest.fn().mockResolvedValue({
                    success: true,
                    cacheUrl: 'https://cache.example.com/abc.png',
                });
                const screenshotFacade = makeScreenshotFacade({
                    isAvailable: jest.fn().mockReturnValue(true),
                    capture: captureMock,
                });
                const { service } = makeService(undefined, screenshotFacade);

                const result = await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    {
                        name: 'Tool A',
                        description: 'desc',
                        source_url: 'https://example.com',
                        category: 'AI',
                        images: ['https://existing.png'],
                    } as any,
                );

                expect(captureMock).not.toHaveBeenCalled();
                expect(result.status).toBe('success');
                // Exactly the no-provider outcome: the images as sent, nothing prepended.
                expect(dataRepo.writeItem).toHaveBeenCalledWith(
                    expect.objectContaining({ images: ['https://existing.png'] }),
                );
            });
        });

        it('demo off: still captures when a provider is available (DEMO unset)', async () => {
            const savedDemo = process.env.DEMO;
            delete process.env.DEMO;
            try {
                const dataRepo = makeDataRepoMock();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const captureMock = jest.fn().mockResolvedValue({
                    success: true,
                    cacheUrl: 'https://cache.example.com/abc.png',
                });
                const screenshotFacade = makeScreenshotFacade({
                    isAvailable: jest.fn().mockReturnValue(true),
                    capture: captureMock,
                });
                const { service } = makeService(undefined, screenshotFacade);

                await service.submitItem(
                    makeWork() as any,
                    makeUser() as any,
                    {
                        name: 'Tool A',
                        description: 'desc',
                        source_url: 'https://example.com',
                        category: 'AI',
                    } as any,
                );

                expect(captureMock).toHaveBeenCalledTimes(1);
                expect(dataRepo.writeItem).toHaveBeenCalledWith(
                    expect.objectContaining({ images: ['https://cache.example.com/abc.png'] }),
                );
            } finally {
                if (savedDemo !== undefined) process.env.DEMO = savedDemo;
            }
        });

        it('skips screenshot capture when source_url is missing', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const captureMock = jest.fn();
            const screenshotFacade = makeScreenshotFacade({
                isAvailable: jest.fn().mockReturnValue(true),
                capture: captureMock,
            });
            const { service } = makeService(undefined, screenshotFacade);

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: '',
                    category: 'AI',
                } as any,
            );

            expect(captureMock).not.toHaveBeenCalled();
        });

        it('continues when screenshot capture rejects (warn-only, no rethrow)', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const screenshotFacade = makeScreenshotFacade({
                isAvailable: jest.fn().mockReturnValue(true),
                capture: jest.fn().mockRejectedValue(new Error('upstream 500')),
            });
            const { service } = makeService(undefined, screenshotFacade);

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            // Should still succeed — screenshot is best-effort.
            expect(result.status).toBe('success');
            expect(dataRepo.writeItem).toHaveBeenCalled();
        });

        it('does not modify images when screenshot capture returns success:false', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const screenshotFacade = makeScreenshotFacade({
                isAvailable: jest.fn().mockReturnValue(true),
                capture: jest.fn().mockResolvedValue({ success: false }),
            });
            const { service } = makeService(undefined, screenshotFacade);

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            const written = dataRepo.writeItem.mock.calls[0][0] as { images: string[] };
            expect(written.images).toEqual([]);
        });

        it('writes a default markdown body when none is provided', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'A short description',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(dataRepo.writeItemMarkdown).toHaveBeenCalledWith(
                expect.any(Object),
                expect.stringContaining('# Tool A'),
            );
            expect(dataRepo.writeItemMarkdown.mock.calls[0][1]).toContain('A short description');
            expect(dataRepo.writeItemMarkdown.mock.calls[0][1]).toContain(
                '[https://example.com](https://example.com)',
            );
        });

        it('passes through DTO with positional shape: cloneOrPull → DataRepository.create → getConfig', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
            expect(dataRepoCreateMock).toHaveBeenCalledWith('/tmp/work-1/data');
            expect(dataRepo.getConfig).toHaveBeenCalled();
        });

        it('stages the default settings written for a repository without them along with the item', async () => {
            const dataRepo = Object.assign(makeDataRepoMock(), {
                wroteDefaultConfig: true,
                getConfigFile: jest.fn(() => '.works/works.yml'),
                ensureDefaultConfig: jest.fn().mockResolvedValue({ autoapproval: false }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(dataRepo.ensureDefaultConfig).not.toHaveBeenCalled();
            expect(gitFacade.add).toHaveBeenCalledWith('github', '/tmp/work-1/data', [
                '.works/works.yml',
                'data/tool-a',
            ]);
        });

        it('commits with `Add <name>` message and pushes with workOwner identity (PR path)', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const work = makeWork();
            const { service, gitFacade } = makeService();

            await service.submitItem(
                work as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(gitFacade.add).toHaveBeenCalledWith('github', '/tmp/work-1/data', [
                'data/tool-a',
            ]);
            expect(gitFacade.commit).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'Add Tool A',
                { name: 'Octocat', email: 'octo@example.com' },
            );
            expect(gitFacade.push).toHaveBeenCalledWith(
                { dir: '/tmp/work-1/data' },
                {
                    userId: 'owner-1',
                    providerId: 'github',
                    workId: 'work-1',
                },
            );
        });

        it('builds PR title with date-fns format MM/dd/yyyy HH:mm', async () => {
            jest.setSystemTime(new Date('2026-05-08T12:34:00Z'));
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'My Tool',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            const prCall = gitFacade.createPullRequest.mock.calls[0][0];
            // The exact HH:mm depends on the runner timezone (date-fns
            // formats in local time), so only pin the structural shape.
            expect(prCall.title).toMatch(/^Add My Tool - \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
        });

        it('includes badge information in PR body when item has badges', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepo.writeItem = jest.fn(async (item: any) => {
                // Mutate the item to inject badges before the PR body is built.
                item.badges = {
                    security: { value: 'A+', details: 'green' },
                    license: { value: 'MIT' },
                    quality: { value: '95', details: 'lints clean' },
                };
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            const prCall = gitFacade.createPullRequest.mock.calls[0][0];
            expect(prCall.body).toContain('**Badges:**');
            expect(prCall.body).toContain('- Security: A+ (green)');
            expect(prCall.body).toContain('- License: MIT');
            expect(prCall.body).toContain('- Quality: 95 (lints clean)');
        });

        it('omits the badges section from PR body when item has no badges', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            const prCall = gitFacade.createPullRequest.mock.calls[0][0];
            expect(prCall.body).not.toContain('**Badges:**');
        });

        it('includes brand and brand_logo_url in PR body only when present', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    brand: 'AcmeCo',
                    brand_logo_url: 'https://acme.com/logo.png',
                } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body).toContain('**Brand:** AcmeCo');
            expect(body).toContain('**Brand Logo:** https://acme.com/logo.png');
        });

        it('joins tags with ", " in PR body, falling back to empty string for non-array tags', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    tags: ['ai', 'productivity'],
                } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body).toContain('**Tags:** ai, productivity');
        });

        it('forwards createPullRequest with workOwner.id (NOT submitter.id) in options', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const work = makeWork();
            const submitter = makeUser({ id: 'submitter-1' });
            const { service, gitFacade } = makeService();

            await service.submitItem(
                work as any,
                submitter as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            const opts = gitFacade.createPullRequest.mock.calls[0][1];
            expect(opts).toEqual({
                userId: 'owner-1',
                providerId: 'github',
                workId: 'work-1',
            });
        });

        it('returns success envelope with pr_number/pr_url/branch_name in PR mode', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(result.status).toBe('success');
            expect(result.pr_number).toBe(7);
            expect(result.pr_url).toBe('https://github.com/acme/best-tools-data/pull/7');
            expect(result.pr_branch_name).toMatch(/^item-tool-a-/);
            expect(result.auto_merged).toBe(false);
            expect(result.item).toEqual(expect.objectContaining({ name: 'Tool A' }));
        });

        it('returns success envelope with direct_commit:true and message mentioning the default branch (direct mode)', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockResolvedValue({ autoapproval: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService(
                makeGitFacade({
                    getMainBranch: jest.fn().mockResolvedValue('trunk'),
                }),
            );

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(result.direct_commit).toBe(true);
            expect(result.message).toContain('trunk');
        });

        it('throws-wrapper: any error inside submitItem returns {status:"error", message}', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                cloneOrPull: jest.fn().mockRejectedValue(new Error('boom: clone failed')),
            });
            const { service } = makeService(gitFacade);

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toBe('boom: clone failed');
            expect(result.item_name).toBe('Tool A');
            expect(result.slug).toBe('best-tools');
        });

        it('does NOT leak a non-Error throwable; returns generic message instead', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            // A non-Error value (e.g. a raw object/string) must not have its
            // contents surfaced to the API client via `error.message`.
            const gitFacade = makeGitFacade({
                cloneOrPull: jest
                    .fn()
                    .mockRejectedValue({ internalSecret: 's3cr3t-connection-string' }),
            });
            const { service } = makeService(gitFacade);

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toBe('An unexpected error occurred');
            expect(JSON.stringify(result)).not.toContain('s3cr3t-connection-string');
        });

        it('rethrow→error envelope when switching to main branch fails in direct-commit mode', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockResolvedValue({ autoapproval: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                switchBranch: jest.fn().mockRejectedValue(new Error('fs locked')),
            });
            const { service } = makeService(gitFacade);

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toBe('Failed to switch to main branch for direct commit');
        });

        it('skips switchBranch in direct-commit mode when defaultBranch is null (graceful no-op)', async () => {
            const dataRepo = makeDataRepoMock({
                getConfig: jest.fn().mockResolvedValue({ autoapproval: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                getMainBranch: jest.fn().mockResolvedValue(null),
            });
            const { service } = makeService(gitFacade);

            const result = await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Tool A',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                } as any,
            );

            // No switchBranch call (defaultBranch was null), but the rest
            // of the path still runs and returns success.
            expect(gitFacade.switchBranch).not.toHaveBeenCalled();
            expect(result.status).toBe('success');
            expect(result.direct_commit).toBe(true);
        });

        it('uses the slugified name when caller-supplied slug becomes empty after slugification', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            // submitItemDto.slug is provided but empty → falls back to slugifyText(name).
            // Then writeItem path runs slugifyText(itemWithMarkdown.slug || itemWithMarkdown.name)
            // again, which preserves the value.
            await service.submitItem(
                makeWork() as any,
                makeUser() as any,
                {
                    name: 'Real Name',
                    description: 'desc',
                    source_url: 'https://example.com',
                    category: 'AI',
                    slug: '',
                } as any,
            );

            expect(dataRepo.writeItem).toHaveBeenCalledWith(
                expect.objectContaining({ slug: 'real-name' }),
            );
        });
    });

    describe('removeItem', () => {
        it('returns error envelope when item does not exist', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(false),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'missing' } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toContain("'missing' not found");
            expect(result.item_name).toBe('Unknown');
            expect(result.item_slug).toBe('missing');
        });

        it('removes the item published straight away from the shared copy, with no copy of its own', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({ name: 'Tool A', slug: 'tool-a' }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            const [[clone]] = gitFacade.cloneOrPull.mock.calls;
            expect(result.status).toBe('success');
            expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
            expect(clone.checkoutKey).toBeUndefined();
            expect(gitFacade.removeLocalDir).not.toHaveBeenCalled();
        });

        it('removes the item as a pull request from the shared copy, which the README step switches to its branch', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({ name: 'Tool A', slug: 'tool-a' }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', create_pull_request: true } as any,
            );

            const [[clone]] = gitFacade.cloneOrPull.mock.calls;
            expect(result.status).toBe('success');
            expect(result.pr_branch_name).toBeTruthy();
            expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
            expect(clone.checkoutKey).toBeUndefined();
            expect(gitFacade.removeLocalDir).not.toHaveBeenCalled();
        });

        it('returns error envelope when getItem returns null even after itemExists==true', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue(null),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'flaky' } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toContain('Failed to retrieve item details');
        });

        it('returns error envelope when removeItem itself returns false', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(false),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            expect(result.status).toBe('error');
            expect(result.item_name).toBe('Tool A');
            expect(result.message).toContain("Failed to remove item 'tool-a'");
        });

        it('commits to main directly when create_pull_request is not true', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            // switchBranch is called with 'main' (NOT a remove- branch).
            expect(gitFacade.switchBranch).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'main',
            );
            expect(gitFacade.createPullRequest).not.toHaveBeenCalled();
            expect(result.status).toBe('success');
            expect(result.pr_number).toBeUndefined();
            expect(result.message).toContain('removed successfully');
        });

        describe('when the push to main is refused', () => {
            const removableItem = () =>
                makeDataRepoMock({
                    itemExists: jest.fn().mockResolvedValue(true),
                    getItem: jest.fn().mockResolvedValue({
                        name: 'Tool A',
                        source_url: 'https://example.com',
                        category: 'AI',
                    }),
                    removeItem: jest.fn().mockResolvedValue(true),
                });

            it('takes the commit back, pulls, removes the item again and pushes once more', async () => {
                const dataRepo = removableItem();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refusedPush()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.removeItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a' } as any,
                );

                expect(gitFacade.resetBranchTo).toHaveBeenCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'main',
                    'sha-before',
                    ['data/tool-a'],
                );
                expect(gitFacade.pull).toHaveBeenCalledTimes(1);
                expect(dataRepo.removeItem).toHaveBeenCalledTimes(2);
                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('success');
            });

            it('leaves no commit behind when the second push is refused too', async () => {
                dataRepoCreateMock.mockResolvedValue(removableItem());
                const gitFacade = makeGitFacade(
                    headMovingGit(jest.fn().mockRejectedValue(refusedPush())),
                );
                const { service } = makeService(gitFacade);

                const result = await service.removeItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a' } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(gitFacade.resetBranchTo).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('error');
            });

            it('answers that the item could not be removed when it was gone after the pull', async () => {
                const dataRepo = removableItem();
                dataRepo.removeItem.mockResolvedValueOnce(true).mockResolvedValue(false);
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refusedPush()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.removeItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a' } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(result.status).toBe('error');
                expect(result.item_name).toBe('Tool A');
                expect(result.message).toContain("Failed to remove item 'tool-a'");
            });

            it('keeps the pull request mode as it was', async () => {
                dataRepoCreateMock.mockResolvedValue(removableItem());
                const gitFacade = makeGitFacade(
                    headMovingGit(jest.fn().mockRejectedValue(refusedPush())),
                );
                const { service } = makeService(gitFacade);

                const result = await service.removeItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', create_pull_request: true } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(result.status).toBe('error');
            });
        });

        it('creates a PR when create_pull_request is true, with `remove-<slug>-<ts>` branch', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', create_pull_request: true } as any,
            );

            expect(gitFacade.switchBranch).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                expect.stringMatching(/^remove-tool-a-\d+$/),
                true,
            );
            expect(gitFacade.createPullRequest).toHaveBeenCalled();
            expect(result.status).toBe('success');
            expect(result.pr_number).toBe(7);
            expect(result.pr_branch_name).toMatch(/^remove-tool-a-/);
        });

        it('uses commit message `Remove <name> - <reason>` when reason is provided', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', reason: 'spam' } as any,
            );

            expect(gitFacade.commit).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'Remove Tool A - spam',
                expect.any(Object),
            );
        });

        it('uses bare `Remove <name>` commit message when no reason is provided', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            expect(gitFacade.commit).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'Remove Tool A',
                expect.any(Object),
            );
        });

        it('PR body includes the reason when provided, omits it otherwise', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', reason: 'spam', create_pull_request: true } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body).toContain('**Reason:** spam');
        });

        it('PR body omits Reason when reason is missing', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', create_pull_request: true } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body).not.toContain('**Reason:**');
        });

        it('uses addAll (NOT add) for staging the item folder', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            expect(gitFacade.addAll).toHaveBeenCalledWith('github', '/tmp/work-1/data', {
                paths: ['data/tool-a'],
            });
            expect(gitFacade.add).not.toHaveBeenCalled();
        });

        it('swallows switch-to-main error in direct-commit mode (does NOT abort)', async () => {
            const dataRepo = makeDataRepoMock({
                itemExists: jest.fn().mockResolvedValue(true),
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    category: 'AI',
                }),
                removeItem: jest.fn().mockResolvedValue(true),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                switchBranch: jest.fn().mockRejectedValue(new Error('fs locked')),
            });
            const { service } = makeService(gitFacade);

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            // switchBranch failure is logged & swallowed (.catch returns null) —
            // the removal still proceeds and succeeds.
            expect(result.status).toBe('success');
        });

        it('returns generic error envelope when an outer step throws (e.g. cloneOrPull)', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                cloneOrPull: jest.fn().mockRejectedValue(new Error('clone exploded')),
            });
            const { service } = makeService(gitFacade);

            const result = await service.removeItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            expect(result.status).toBe('error');
            expect(result.item_name).toBe('Unknown');
            expect(result.item_slug).toBe('tool-a');
            expect(result.message).toBe('clone exploded');
        });
    });

    describe('updateItem', () => {
        it('returns error envelope when existingItem is null', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue(null),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'missing', featured: true } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toContain("'missing' not found");
        });

        it('updates the item published straight away from the shared copy, with no copy of its own', async () => {
            const item = { name: 'Tool A', slug: 'tool-a', source_url: 'https://example.com' };
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue(item),
                updateItemMetadata: jest.fn().mockResolvedValue({ ...item, featured: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            const [[clone]] = gitFacade.cloneOrPull.mock.calls;
            expect(result.status).toBe('success');
            expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
            expect(clone.checkoutKey).toBeUndefined();
            expect(gitFacade.removeLocalDir).not.toHaveBeenCalled();
        });

        it('updates the item as a pull request from the shared copy, as before', async () => {
            const item = { name: 'Tool A', slug: 'tool-a', source_url: 'https://example.com' };
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue(item),
                updateItemMetadata: jest.fn().mockResolvedValue({ ...item, featured: true }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true, create_pull_request: true } as any,
            );

            const [[clone]] = gitFacade.cloneOrPull.mock.calls;
            expect(result.status).toBe('success');
            expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
            expect(clone.checkoutKey).toBeUndefined();
            expect(gitFacade.removeLocalDir).not.toHaveBeenCalled();
        });

        it('returns error envelope when getItem rejects (caught → null)', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockRejectedValue(new Error('disk error')),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a' } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toContain("'tool-a' not found");
        });

        it('returns error envelope when updateItemMetadata returns null', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: false,
                    order: 0,
                }),
                updateItemMetadata: jest.fn().mockResolvedValue(null),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(result.status).toBe('error');
            expect(result.message).toContain("Failed to update item 'tool-a'");
        });

        it('passes only the explicitly-set fields into updateItemMetadata', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                    featured: false,
                    order: 0,
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                    featured: true,
                    order: 5,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true, order: 5 } as any,
            );

            expect(dataRepo.updateItemMetadata).toHaveBeenCalledWith('tool-a', {
                featured: true,
                order: 5,
                edited_fields: ['featured', 'order'],
            });
        });

        it.each([
            [
                'the tags that were sent',
                ['Maps', 'Travel'],
                { tags: ['Maps', 'Travel'], edited_fields: ['tags'] },
            ],
            ['no tags for an empty list', [], { tags: [], edited_fields: ['tags'] }],
            ['nothing about tags when they were left out', undefined, {}],
            ['nothing about tags for null', null, {}],
        ])('writes %s', async (_case, tags, expected) => {
            const item = { name: 'Atlas', source_url: 'https://example.com', tags: ['Maps'] };
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue(item),
                updateItemMetadata: jest.fn().mockResolvedValue(item),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const sent = { item_slug: 'atlas', tags } as any;
            await service.updateItem(makeWork() as any, makeUser() as any, sent);

            expect(dataRepo.updateItemMetadata).toHaveBeenCalledWith('atlas', expected);
        });

        it('treats order:null as "not provided" (does NOT include in updates)', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                    featured: false,
                    order: 7,
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                    featured: true,
                    order: 7,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true, order: null } as any,
            );

            expect(dataRepo.updateItemMetadata).toHaveBeenCalledWith('tool-a', {
                featured: true,
                edited_fields: ['featured'],
            });
            // order field should NOT be present in the update payload.
            expect(
                Object.prototype.hasOwnProperty.call(
                    dataRepo.updateItemMetadata.mock.calls[0][1],
                    'order',
                ),
            ).toBe(false);
        });

        it('clears health + source_validation when source_url changes from existing', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://new.example.com',
                    featured: false,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    source_url: 'https://new.example.com',
                } as any,
            );

            expect(dataRepo.updateItemMetadata).toHaveBeenCalledWith('tool-a', {
                source_url: 'https://new.example.com',
                health: { status: 'unchecked' },
                source_validation: undefined,
                edited_fields: ['source_url'],
            });
        });

        it('does NOT clear health when source_url is repeated identically', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    source_url: 'https://example.com',
                    featured: true,
                } as any,
            );

            const update = dataRepo.updateItemMetadata.mock.calls[0][1] as Record<string, unknown>;
            expect(update.source_url).toBe('https://example.com');
            expect(update.health).toBeUndefined();
            expect(Object.prototype.hasOwnProperty.call(update, 'health')).toBe(false);
        });

        describe('when the push to main is refused', () => {
            const updatableItem = () =>
                makeDataRepoMock({
                    getItem: jest.fn().mockResolvedValue({
                        name: 'Tool A',
                        source_url: 'https://example.com',
                        featured: false,
                    }),
                    updateItemMetadata: jest.fn().mockResolvedValue({
                        name: 'Tool A',
                        source_url: 'https://example.com',
                        featured: true,
                    }),
                });

            it('takes the commit back, pulls, applies the fields again and pushes once more', async () => {
                const dataRepo = updatableItem();
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refusedPush()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.updateItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', featured: true } as any,
                );

                expect(gitFacade.resetBranchTo).toHaveBeenCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'main',
                    'sha-before',
                    ['data/tool-a'],
                );
                expect(gitFacade.pull).toHaveBeenCalledTimes(1);
                expect(dataRepo.updateItemMetadata).toHaveBeenCalledTimes(2);
                expect(dataRepo.updateItemMetadata).toHaveBeenLastCalledWith('tool-a', {
                    featured: true,
                    edited_fields: ['featured'],
                });
                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('success');
            });

            it('leaves no commit behind when the second push is refused too', async () => {
                dataRepoCreateMock.mockResolvedValue(updatableItem());
                const gitFacade = makeGitFacade(
                    headMovingGit(jest.fn().mockRejectedValue(refusedPush())),
                );
                const { service } = makeService(gitFacade);

                const result = await service.updateItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', featured: true } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(gitFacade.resetBranchTo).toHaveBeenCalledTimes(2);
                expect(result.status).toBe('error');
            });

            it('answers that the item could not be updated when it was gone after the pull', async () => {
                const dataRepo = updatableItem();
                dataRepo.updateItemMetadata
                    .mockResolvedValueOnce({ name: 'Tool A', featured: true })
                    .mockResolvedValue(null);
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refusedPush()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.updateItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', featured: true } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(result.status).toBe('error');
                expect(result.message).toContain("Failed to update item 'tool-a'");
            });

            it('works the update out again against the item the pull brought', async () => {
                const found = { name: 'Tool A', source_url: 'https://example.com' };
                const pulled = { name: 'Tool A', source_url: 'https://example.com/new' };
                const dataRepo = updatableItem();
                dataRepo.getItem
                    .mockResolvedValueOnce(found)
                    .mockResolvedValueOnce(found)
                    .mockResolvedValue(pulled);
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refusedPush()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.updateItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', source_url: 'https://example.com/new' } as any,
                );

                expect(result.status).toBe('success');
                expect(dataRepo.updateItemMetadata).toHaveBeenLastCalledWith('tool-a', {
                    source_url: 'https://example.com/new',
                });
                expect(gitFacade.commit).toHaveBeenLastCalledWith(
                    'github',
                    '/tmp/work-1/data',
                    'Update Tool A metadata',
                    expect.any(Object),
                );
            });

            it('answers that the item could not be updated when the pull removed it', async () => {
                const dataRepo = updatableItem();
                dataRepo.getItem
                    .mockResolvedValueOnce({ name: 'Tool A', source_url: 'https://example.com' })
                    .mockResolvedValueOnce({ name: 'Tool A', source_url: 'https://example.com' })
                    .mockResolvedValue(null);
                dataRepoCreateMock.mockResolvedValue(dataRepo);
                const gitFacade = makeGitFacade(
                    headMovingGit(
                        jest.fn().mockRejectedValueOnce(refusedPush()).mockResolvedValue(undefined),
                    ),
                );
                const { service } = makeService(gitFacade);

                const result = await service.updateItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', featured: true } as any,
                );

                expect(dataRepo.updateItemMetadata).toHaveBeenCalledTimes(1);
                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(result.status).toBe('error');
                expect(result.message).toContain("Failed to update item 'tool-a'");
            });

            it('keeps the pull request mode as it was', async () => {
                dataRepoCreateMock.mockResolvedValue(updatableItem());
                const gitFacade = makeGitFacade(
                    headMovingGit(jest.fn().mockRejectedValue(refusedPush())),
                );
                const { service } = makeService(gitFacade);

                const result = await service.updateItem(
                    makeWork() as any,
                    makeUser() as any,
                    { item_slug: 'tool-a', featured: true, create_pull_request: true } as any,
                );

                expect(gitFacade.push).toHaveBeenCalledTimes(1);
                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(result.status).toBe('error');
            });
        });

        it('uses commit message "Update <name> source" when sourceUrlChanged', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://new.example.com',
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', source_url: 'https://new.example.com' } as any,
            );

            expect(gitFacade.commit).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'Update Tool A source',
                expect.any(Object),
            );
        });

        it('uses commit message "Update <name> metadata" when source_url is unchanged', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(gitFacade.commit).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                'Update Tool A metadata',
                expect.any(Object),
            );
        });

        it('creates a PR with `update-<slug>-<ts>` branch when create_pull_request is true', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                    order: 3,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    featured: true,
                    order: 3,
                    create_pull_request: true,
                } as any,
            );

            expect(gitFacade.switchBranch).toHaveBeenCalledWith(
                'github',
                '/tmp/work-1/data',
                expect.stringMatching(/^update-tool-a-\d+$/),
                true,
            );
            expect(gitFacade.createPullRequest).toHaveBeenCalled();
            expect(result.status).toBe('success');
            expect(result.pr_number).toBe(7);
            expect(result.pr_branch_name).toMatch(/^update-tool-a-/);
        });

        it('PR title differs based on sourceUrlChanged: "Update source for X" vs "Update X"', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://new.example.com',
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    source_url: 'https://new.example.com',
                    create_pull_request: true,
                } as any,
            );

            const prCall = gitFacade.createPullRequest.mock.calls[0][0];
            expect(prCall.title).toMatch(/^Update source for Tool A - \d{2}\/\d{2}\/\d{4}/);
            expect(prCall.body.startsWith('Update item source')).toBe(true);
        });

        it('PR body when no source change uses "Update item metadata" prefix', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                    order: 0,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    featured: true,
                    create_pull_request: true,
                } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body.startsWith('Update item metadata')).toBe(true);
        });

        it('PR body shows "Order: n/a" when updatedItem.order is null/undefined', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                    order: undefined,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    featured: true,
                    create_pull_request: true,
                } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body).toContain('**Order:** n/a');
        });

        it('PR body coerces falsy `featured` to "false" via String(!!...)', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: false,
                    order: 1,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                {
                    item_slug: 'tool-a',
                    featured: false,
                    create_pull_request: true,
                } as any,
            );

            const body = gitFacade.createPullRequest.mock.calls[0][0].body as string;
            expect(body).toContain('**Featured:** false');
        });

        it('returns success envelope with sourceUrlChanged-flavored message in direct-commit mode', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://old.example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://new.example.com',
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', source_url: 'https://new.example.com' } as any,
            );

            expect(result.status).toBe('success');
            expect(result.message).toContain('source updated');
            expect(result.pr_number).toBeUndefined();
        });

        it('returns success envelope with metadata-flavored message in direct-commit mode', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service } = makeService();

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(result.status).toBe('success');
            expect(result.message).toContain('metadata updated');
        });

        it('uses addAll for staging the item folder', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(gitFacade.addAll).toHaveBeenCalledWith('github', '/tmp/work-1/data', {
                paths: ['data/tool-a'],
            });
            expect(gitFacade.add).not.toHaveBeenCalled();
        });

        it('forwards push with workOwner identity (NOT submitter)', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const submitter = makeUser({ id: 'submitter-9' });
            const { service, gitFacade } = makeService();

            await service.updateItem(
                makeWork() as any,
                submitter as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(gitFacade.push).toHaveBeenCalledWith(
                { dir: '/tmp/work-1/data' },
                {
                    userId: 'owner-1',
                    providerId: 'github',
                    workId: 'work-1',
                },
            );
        });

        it('returns generic error envelope when an outer step throws (e.g. cloneOrPull)', async () => {
            const dataRepo = makeDataRepoMock();
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                cloneOrPull: jest.fn().mockRejectedValue(new Error('clone failed')),
            });
            const { service } = makeService(gitFacade);

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(result.status).toBe('error');
            expect(result.item_name).toBe('Unknown');
            expect(result.message).toBe('clone failed');
        });

        it('swallows switch-to-main error in direct-commit mode (does NOT abort)', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                switchBranch: jest.fn().mockRejectedValue(new Error('fs locked')),
            });
            const { service } = makeService(gitFacade);

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            // switchBranch failure on direct-commit branch is logged & swallowed.
            expect(result.status).toBe('success');
        });

        it('skips switchBranch entirely when defaultBranch is null and PR is not requested', async () => {
            const dataRepo = makeDataRepoMock({
                getItem: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                }),
                updateItemMetadata: jest.fn().mockResolvedValue({
                    name: 'Tool A',
                    source_url: 'https://example.com',
                    featured: true,
                }),
            });
            dataRepoCreateMock.mockResolvedValue(dataRepo);
            const gitFacade = makeGitFacade({
                getMainBranch: jest.fn().mockResolvedValue(null),
            });
            const { service } = makeService(gitFacade);

            const result = await service.updateItem(
                makeWork() as any,
                makeUser() as any,
                { item_slug: 'tool-a', featured: true } as any,
            );

            expect(gitFacade.switchBranch).not.toHaveBeenCalled();
            expect(result.status).toBe('success');
        });
    });
});
