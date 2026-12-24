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
import { uniqueWebsiteRepositoryName } from '../../works/website-repository-ownership';

/**
 * Website repository ownership at creation. The provider's create hands back an EXISTING
 * repository of the same name (without an id) and the template is then force-pushed over it,
 * while a website repository name is derived from the slug and managed storage keeps every
 * account's repositories in one org. So the website create records the repository it MADE,
 * and reuses one it FOUND only when it is provably this Work's (or, for a Work from before the
 * record, when no other Work names it). GitHub and the database are mocks; nothing is pushed
 * anywhere.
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
    organization?: boolean;
    websiteRepositoryFullName?: string | null;
    websiteRepositoryId?: string | null;
}

function managedWork(state: WorkState = {}): Work {
    const work = {
        id: WORK_ID,
        name: 'Tools',
        slug: 'tools',
        gitProvider: 'github',
        organization: state.organization ?? true,
        user: { id: 'user-1' },
        websiteRepositoryFullName: state.websiteRepositoryFullName ?? null,
        websiteRepositoryId: state.websiteRepositoryId ?? null,
        sourceRepository: {
            url: `https://github.com/${ORG}/alice-tools`,
            owner: ORG,
            repo: 'alice-tools',
            type: 'data_repo',
            importedAt: new Date('2026-12-01T00:00:00.000Z'),
            relatedRepositories: {
                data: { owner: ORG, repo: 'alice-tools' },
                work: { owner: ORG, repo: 'alice-tools' },
            },
        },
        getRepoOwner(): string {
            return (
                (this as { sourceRepository?: Work['sourceRepository'] }).sourceRepository
                    ?.relatedRepositories?.website?.owner ?? ORG
            );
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
    created: Array<ReturnType<typeof repository> | null>;
    identity?: { id: string; fullName: string } | null;
    others?: string[];
}) {
    const queue = [...options.created];
    const gitFacade = {
        cloneOrPull: jest.fn().mockResolvedValue('/tmp/template'),
        createRepository: jest.fn(async () => queue.shift()),
        createRepositoryFromTemplate: jest.fn(async () => queue.shift()),
        getRepositoryIdentity: jest.fn().mockResolvedValue(options.identity ?? null),
        // Answers where GitHub's id read says the name leads.
        getRepository: jest.fn(async (owner: string, name: string) => {
            const at = options.identity?.fullName ?? `${owner}/${name}`;
            const [atOwner, atName] = at.split('/');
            return { ...repository(atName), owner: atOwner, fullName: at };
        }),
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
        findById: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue(null),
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

    it('refuses a found repository another Work names, before anything is pushed', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
            others: ['w-other-account'],
        });

        await expect(
            service.initialize(managedWork(), user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toBeInstanceOf(ConflictException);

        expect(works.findOtherWorksResolvingToRepository).toHaveBeenCalledWith(
            ORG,
            'tools-website',
            WORK_ID,
        );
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

    it('keeps the old behaviour for a Work from before the record when no other Work names the found repository', async () => {
        const { service, gitFacade, branchSync, works } = harness({
            created: [repository('tools-website')],
        });

        await service.initialize(managedWork(), user, WebsiteRepositoryCreationMethod.DUPLICATE);

        // Reused, not refused; it already holds branches, so nothing is pushed over them.
        expect(works.findOtherWorksResolvingToRepository).toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(branchSync.addMissingFromTemplate).toHaveBeenCalledTimes(1);
        // Reused, but nothing recorded: the Work delete will keep it.
        expect(works.update).not.toHaveBeenCalled();
    });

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
        expect(works.findOtherWorksResolvingToRepository).not.toHaveBeenCalled();
        expect(gitFacade.getRepositoryIdentity).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });
});

// GitHub forwards the old name of a repository renamed or moved away from it, so the read a
// create does first answers that repository under its new name (`movedFrom` names the old one).
describe('WebsiteGeneratorService — a website name GitHub forwards to a renamed or moved repository', () => {
    function forwarded(name: string) {
        return { ...repository(name), movedFrom: `${ORG}/tools-website` };
    }

    function recordedWork() {
        return managedWork({
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '555',
        });
    }

    it.each([
        WebsiteRepositoryCreationMethod.DUPLICATE,
        WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE,
    ])(
        'follows the website this Work recorded to its new name, records it and creates nothing (%s)',
        async (method) => {
            const { service, gitFacade, branchSync, works } = harness({
                created: [forwarded('tools-old')],
                identity: { id: '555', fullName: `${ORG}/tools-old` },
            });
            const work = recordedWork();

            await service.initialize(work, user, method);

            expect(works.update).toHaveBeenCalledWith(
                WORK_ID,
                expect.objectContaining({
                    websiteRepositoryFullName: `${ORG}/tools-old`,
                    websiteRepositoryId: '555',
                }),
            );
            expect(work.getWebsiteRepo()).toBe('tools-old');
            const creates =
                gitFacade.createRepository.mock.calls.length +
                gitFacade.createRepositoryFromTemplate.mock.calls.length;
            expect(creates).toBe(0);
            expect(gitFacade.push).not.toHaveBeenCalled();
            expect(branchSync.syncFromTemplate).not.toHaveBeenCalled();
        },
    );

    it('follows it for a Work made in the app without moving a role it does not have', async () => {
        const { service, gitFacade, works } = harness({
            created: [forwarded('tools-old')],
            identity: { id: '555', fullName: `${ORG}/tools-old` },
        });
        const work = recordedWork();
        Object.assign(work, { sourceRepository: null });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(works.update).not.toHaveBeenCalled();
        expect(work.websiteRepositoryFullName).toBe(`${ORG}/tools-website`);
        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it.each([
        ['createRepository', WebsiteRepositoryCreationMethod.DUPLICATE],
        ['createRepositoryFromTemplate', WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE],
    ] as const)(
        'makes the website at its name when the name leads to a repository that is not the recorded one (%s)',
        async (call, method) => {
            const { service, gitFacade, works } = harness({
                created: [forwarded('marie-own-site'), repository('tools-website', '777')],
                identity: { id: '999', fullName: `${ORG}/marie-own-site` },
            });
            const work = recordedWork();

            await service.initialize(work, user, method);

            const createCalls = gitFacade[call].mock.calls as unknown[][];
            expect(createCalls).toHaveLength(2);
            const second = JSON.stringify(createCalls[1]);
            expect(second).toContain('"createOverForwardedName":true');
            expect(second).toContain('"name":"tools-website"');
            expect(works.update).toHaveBeenCalledWith(WORK_ID, {
                websiteRepositoryFullName: `${ORG}/tools-website`,
                websiteRepositoryId: '777',
            });
            expect(work.websiteRepositoryId).toBe('777');
        },
    );

    it('uses the new website once GitHub answers the name itself again, and creates nothing', async () => {
        const { service, gitFacade, works } = harness({
            created: [repository('tools-website')],
            identity: { id: '777', fullName: `${ORG}/tools-website` },
        });
        const work = managedWork({
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '777',
        });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it('records the website a run makes after the recorded one was deleted (555 becomes 777)', async () => {
        const { service, gitFacade, works } = harness({
            created: [repository('tools-website', '777')],
        });
        const work = recordedWork();

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(works.update).toHaveBeenCalledWith(WORK_ID, {
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '777',
        });
        expect(gitFacade.push).toHaveBeenCalledTimes(1);
    });

    it('refuses a forwarded name for a Work with no record of it, and makes nothing', async () => {
        const { service, gitFacade, works } = harness({
            created: [forwarded('marie-own-site')],
            identity: { id: '999', fullName: `${ORG}/marie-own-site` },
        });
        const work = managedWork();

        await expect(
            service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toMatchObject({
            response: expect.objectContaining({
                code: 'website_repository_not_owned',
                message: expect.stringContaining(
                    `GitHub leads that name on to ${ORG}/marie-own-site, which was renamed or moved, and this Work has no record of creating it. If that is this Work's website, rename it back to tools-website, then run this Work again`,
                ),
            }),
        });
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it('makes nothing and writes nothing when GitHub does not say which repository the name leads to', async () => {
        const { service, gitFacade, works } = harness({
            created: [forwarded('marie-own-site')],
            identity: null,
        });
        const work = recordedWork();

        await expect(
            service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it('stops when a second create still answers a forwarded name', async () => {
        const { service, gitFacade, works } = harness({
            created: [forwarded('marie-own-site'), forwarded('marie-own-site')],
            identity: { id: '999', fullName: `${ORG}/marie-own-site` },
        });
        const work = recordedWork();

        await expect(
            service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(2);
        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });
});

/**
 * A small GitHub for runs in a row: repositories by full name with their ids, the old names it
 * forwards (a forwarding ends once a repository holds the old name), and a create that reads
 * the name first and answers what is there without an id, as the plugin does.
 */
function smallGitHub(start: {
    repositories: Record<string, string>;
    forwards?: Record<string, string>;
}) {
    const ids = new Map(Object.entries(start.repositories));
    const forwards = new Map(Object.entries(start.forwards ?? {}));
    let nextId = 777;

    function resolve(fullName: string): string | null {
        if (ids.has(fullName)) {
            return fullName;
        }
        const to = forwards.get(fullName);
        if (to && ids.has(to)) {
            return to;
        }
        return null;
    }

    function answerAt(fullName: string, requested: string) {
        const [owner, name] = fullName.split('/');
        const moved = fullName !== requested;
        return {
            ...repository(name),
            owner,
            fullName,
            url: `https://github.com/${fullName}`,
            cloneUrl: `https://github.com/${fullName}.git`,
            ...(moved ? { movedFrom: requested } : {}),
        };
    }

    function create(owner: string, name: string, overForwardedName: boolean) {
        const requested = `${owner}/${name}`;
        const at = resolve(requested);
        const forwardedOnly = at !== null && at !== requested;
        const makes = at === null || (forwardedOnly && overForwardedName);
        if (!makes) {
            return answerAt(at as string, requested);
        }
        const id = String(nextId);
        nextId += 1;
        ids.set(requested, id);
        forwards.delete(requested);
        return { ...answerAt(requested, requested), id };
    }

    return {
        ids,
        forwards,
        wire(gitFacade: ReturnType<typeof harness>['gitFacade']) {
            (gitFacade.getRepositoryIdentity as jest.Mock).mockImplementation(
                async (owner: string, repo: string) => {
                    const at = resolve(`${owner}/${repo}`);
                    if (!at) {
                        return null;
                    }
                    return { id: ids.get(at) as string, fullName: at };
                },
            );
            (gitFacade.getRepository as jest.Mock).mockImplementation(
                async (owner: string, name: string) => {
                    const at = resolve(`${owner}/${name}`);
                    if (!at) {
                        return null;
                    }
                    return answerAt(at, `${owner}/${name}`);
                },
            );
            const createAs = (options: {
                name: string;
                organization?: string;
                createOverForwardedName?: boolean;
            }) =>
                create(
                    options.organization ?? ORG,
                    options.name,
                    options.createOverForwardedName === true,
                );
            (gitFacade.createRepository as jest.Mock).mockImplementation(async (options) =>
                createAs(options),
            );
            (gitFacade.createRepositoryFromTemplate as jest.Mock).mockImplementation(
                async (_owner: string, _repo: string, options) => createAs(options),
            );
        },
    };
}

// Each case runs the website step three times on the same Work: the first run decides, and the
// second and third must find the same website again, make nothing more and write no new record.
describe('WebsiteGeneratorService — three runs after a website repository was renamed, moved or deleted', () => {
    const FALLBACK = uniqueWebsiteRepositoryName('tools-website', WORK_ID);

    const cases = [
        {
            name: 'the recorded website, renamed in the same account',
            organization: true,
            record: { fullName: `${ORG}/tools-website`, id: '555' },
            github: {
                repositories: { [`${ORG}/tools-old`]: '555' },
                forwards: { [`${ORG}/tools-website`]: `${ORG}/tools-old` },
            },
            website: { fullName: `${ORG}/tools-old`, id: '555' },
            made: 0,
        },
        {
            name: 'the recorded website, moved to another account under a new name',
            organization: false,
            record: { fullName: `${ORG}/tools-website`, id: '555' },
            github: {
                repositories: { 'mara-team/site': '555' },
                forwards: { [`${ORG}/tools-website`]: 'mara-team/site' },
            },
            website: { fullName: 'mara-team/site', id: '555' },
            made: 0,
        },
        {
            name: 'the recorded website, in a personal account that was renamed',
            organization: false,
            record: { fullName: `${ORG}/tools-website`, id: '555' },
            github: {
                repositories: { 'mara-lind-2/tools-website': '555' },
                forwards: { [`${ORG}/tools-website`]: 'mara-lind-2/tools-website' },
            },
            website: { fullName: 'mara-lind-2/tools-website', id: '555' },
            made: 0,
        },
        {
            name: 'another repository renamed out of the way of the recorded name',
            organization: true,
            record: { fullName: `${ORG}/tools-website`, id: '555' },
            github: {
                repositories: { [`${ORG}/marie-own-site`]: '999' },
                forwards: { [`${ORG}/tools-website`]: `${ORG}/marie-own-site` },
            },
            website: { fullName: `${ORG}/tools-website`, id: '777' },
            made: 1,
        },
        {
            name: 'the recorded website, deleted',
            organization: true,
            record: { fullName: `${ORG}/tools-website`, id: '555' },
            github: { repositories: {} },
            website: { fullName: `${ORG}/tools-website`, id: '777' },
            made: 1,
        },
        {
            name: 'a reserved name that only leads on to a renamed repository (a first run)',
            organization: true,
            record: { fullName: `${ORG}/tools-website`, id: null },
            github: {
                repositories: { [`${ORG}/marie-own-site`]: '999' },
                forwards: { [`${ORG}/tools-website`]: `${ORG}/marie-own-site` },
            },
            website: { fullName: `${ORG}/${FALLBACK}`, id: '777' },
            made: 1,
        },
    ];

    it.each(
        cases.flatMap((entry) => [
            [entry.name, WebsiteRepositoryCreationMethod.DUPLICATE, entry] as const,
            [entry.name, WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE, entry] as const,
        ]),
    )('%s (%s)', async (_name, method, entry) => {
        const { service, gitFacade } = harness({ created: [] });
        const github = smallGitHub(entry.github);
        github.wire(gitFacade);
        const work = managedWork({
            organization: entry.organization,
            websiteRepositoryFullName: entry.record.fullName,
            websiteRepositoryId: entry.record.id,
        });
        const before = new Map(github.ids);

        for (let run = 1; run <= 3; run += 1) {
            await service.initialize(work, user, method);

            expect({
                run,
                fullName: work.websiteRepositoryFullName,
                id: work.websiteRepositoryId,
            }).toEqual({
                run,
                ...entry.website,
            });
            expect({ run, made: github.ids.size - before.size }).toEqual({ run, made: entry.made });
        }
        for (const [fullName, id] of before) {
            expect(github.ids.get(fullName)).toBe(id);
        }
    });

    it('leaves the reserved name leading where it led', async () => {
        const { service, gitFacade } = harness({ created: [] });
        const github = smallGitHub(cases[5].github);
        github.wire(gitFacade);
        const work = managedWork({ websiteRepositoryFullName: `${ORG}/tools-website` });

        await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

        expect(github.forwards.get(`${ORG}/tools-website`)).toBe(`${ORG}/marie-own-site`);
        expect(work.getWebsiteRepo()).toBe(FALLBACK);
    });

    it('stops on every run for a Work with no record of its name, and makes nothing', async () => {
        const { service, gitFacade } = harness({ created: [] });
        const github = smallGitHub(cases[5].github);
        github.wire(gitFacade);
        const work = managedWork();
        Object.assign(work, { sourceRepository: null });

        for (let run = 1; run <= 3; run += 1) {
            await expect(
                service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE),
            ).rejects.toMatchObject({
                response: expect.objectContaining({ code: 'website_repository_not_owned' }),
            });
        }
        expect(github.ids.size).toBe(1);
        expect(work.websiteRepositoryId).toBeNull();
    });
});
