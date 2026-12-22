import { Work } from '../../entities/work.entity';
import {
    CLAIM_KEPT_REPOSITORY_REASONS,
    planClaimRepositoryTransfers,
    type ClaimRepositoryTransferReads,
} from '../claim-repository-transfer';

/**
 * Owner-claim repository transfer: which repositories an accepted owner-claim may hand to the
 * claimant, for good. Managed storage keeps every account's repositories in one org and a
 * derived `<slug>-data` / `<slug>-website` is shared by every Work with that slug, so only a
 * repository this Work recorded making, by the name it recorded, is transferred. Real `Work`
 * entities (so names resolve as `Work.getRelatedRepository` resolves them); every read is a
 * mock.
 */

const ORG = 'ever-works-cloud';
const WORK_ID = '0f1e2d3c-4b5a-4968-8776-655443322110';
const DATA_ID = '111111';
const WEBSITE_ID = '222222';

/** A managed Directory Work that recorded making both repositories. */
function work(overrides: Partial<Work> = {}): Work {
    return Object.assign(new Work(), {
        id: WORK_ID,
        slug: 'awesome-go',
        kind: 'directory',
        owner: ORG,
        storageProvider: 'ever-works-git',
        websiteRepositoryFullName: `${ORG}/awesome-go-website`,
        websiteRepositoryId: WEBSITE_ID,
        sourceRepository: {
            url: `https://github.com/${ORG}/alice-awesome-go`,
            owner: ORG,
            repo: 'alice-awesome-go',
            type: 'data_repo',
            importedAt: new Date('2026-12-03T00:00:00.000Z'),
            repositoryId: DATA_ID,
            relatedRepositories: { data: { owner: ORG, repo: 'alice-awesome-go' } },
        },
        ...overrides,
    } as Partial<Work>);
}

/** An App Work whose private copy this Work made (the platform recorded GitHub's id). */
function appWork(source: Record<string, unknown> = {}): Work {
    return work({
        kind: 'app',
        owner: 'alice',
        storageProvider: 'github',
        websiteRepositoryFullName: null,
        websiteRepositoryId: null,
        sourceRepository: {
            url: 'https://github.com/alice/shop-copy',
            owner: 'alice',
            repo: 'shop-copy',
            type: 'app_private_copy',
            importedAt: new Date('2026-12-03T00:00:00.000Z'),
            relatedRepositories: { website: { owner: 'alice', repo: 'shop-copy' } },
            upstream: { owner: 'acme', repo: 'shop', defaultBranch: 'main' },
            createdByThisWork: true,
            repositoryId: '333333',
            ...source,
        } as unknown as Work['sourceRepository'],
    });
}

const GITHUB: Record<string, { id: string; fullName: string }> = {
    [`${ORG}/alice-awesome-go`]: { id: DATA_ID, fullName: `${ORG}/alice-awesome-go` },
    [`${ORG}/awesome-go-website`]: { id: WEBSITE_ID, fullName: `${ORG}/awesome-go-website` },
    'alice/shop-copy': { id: '333333', fullName: 'alice/shop-copy' },
};

function reads(
    options: {
        others?: Record<string, readonly string[]> | Error;
        identity?: Record<string, { id: string; fullName: string } | null | Error>;
    } = {},
): ClaimRepositoryTransferReads & { otherWorksNaming: jest.Mock; identity: jest.Mock } {
    return {
        otherWorksNaming: jest.fn(async (owner: string, repo: string) => {
            if (options.others instanceof Error) throw options.others;
            return options.others?.[`${owner}/${repo}`] ?? [];
        }),
        identity: jest.fn(async (owner: string, repo: string) => {
            const key = `${owner}/${repo}`;
            const answer =
                options.identity && key in options.identity ? options.identity[key] : GITHUB[key];
            if (answer instanceof Error) throw answer;
            return answer ?? null;
        }),
    };
}

const httpError = (status: number) =>
    Object.assign(new Error(`HTTP ${status} with a token hint`), { status });

describe('planClaimRepositoryTransfers', () => {
    it('transfers the recorded data and website repositories once GitHub answers the recorded ids', async () => {
        const read = reads();

        const plans = await planClaimRepositoryTransfers(work(), read);

        expect(plans).toEqual([
            {
                role: 'data',
                owner: ORG,
                repo: 'alice-awesome-go',
                fullName: `${ORG}/alice-awesome-go`,
                transfer: true,
            },
            {
                role: 'website',
                owner: ORG,
                repo: 'awesome-go-website',
                fullName: `${ORG}/awesome-go-website`,
                transfer: true,
            },
        ]);
        expect(read.otherWorksNaming).toHaveBeenCalledWith(ORG, 'alice-awesome-go');
        expect(read.identity).toHaveBeenCalledWith(ORG, 'alice-awesome-go');
        expect(read.identity).toHaveBeenCalledWith(ORG, 'awesome-go-website');
        // Never the derived data name: the Work recorded another.
        expect(read.identity).not.toHaveBeenCalledWith(ORG, 'awesome-go-data');
    });

    describe('data repository', () => {
        it('keeps it off Ever Works Git storage: a recorded id there is only an identity, not a creation record', async () => {
            const read = reads();

            const [data] = await planClaimRepositoryTransfers(
                work({ storageProvider: 'github' }),
                read,
            );

            expect(data).toMatchObject({
                fullName: `${ORG}/alice-awesome-go`,
                transfer: false,
                code: 'not_created_by_this_work',
                reason: expect.stringContaining('storage is not Ever Works Git'),
            });
            expect(read.identity).not.toHaveBeenCalledWith(ORG, 'alice-awesome-go');
        });

        it('keeps a derived <slug>-data when no data repository is recorded, and never asks about it', async () => {
            const read = reads();

            const [data] = await planClaimRepositoryTransfers(
                work({ sourceRepository: undefined }),
                read,
            );

            expect(data).toMatchObject({
                fullName: `${ORG}/awesome-go-data`,
                transfer: false,
                code: 'not_created_by_this_work',
                reason: 'no data repository is recorded for this Work',
            });
            expect(read.identity).not.toHaveBeenCalledWith(ORG, 'awesome-go-data');
        });

        it('keeps a recorded data repository that is not the one the Work was created with', async () => {
            const [data] = await planClaimRepositoryTransfers(
                work({
                    sourceRepository: {
                        ...work().sourceRepository!,
                        relatedRepositories: { data: { owner: ORG, repo: 'someone-elses-data' } },
                    },
                }),
                reads(),
            );

            expect(data).toMatchObject({
                fullName: `${ORG}/someone-elses-data`,
                transfer: false,
                reason: 'it is not the repository this Work was created with',
            });
        });

        it('keeps it without a GitHub id recorded at creation', async () => {
            const [data] = await planClaimRepositoryTransfers(
                work({ sourceRepository: { ...work().sourceRepository!, repositoryId: 'abc' } }),
                reads(),
            );

            expect(data).toMatchObject({
                transfer: false,
                code: 'not_created_by_this_work',
                reason: 'no GitHub id was recorded for it when this Work created it',
            });
        });

        it('keeps a Repository Work’s data repository: the existing repository it wraps', async () => {
            const plans = await planClaimRepositoryTransfers(work({ kind: 'repo' }), reads());

            expect(plans).toEqual([
                expect.objectContaining({
                    role: 'data',
                    transfer: false,
                    reason: 'it is the existing repository a Repository Work wraps',
                }),
            ]);
        });
    });

    describe('website repository', () => {
        it('keeps a <slug>-website this Work has no record of making (a Work from before the record)', async () => {
            const read = reads();

            const [, website] = await planClaimRepositoryTransfers(
                work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
                read,
            );

            expect(website).toMatchObject({
                fullName: `${ORG}/awesome-go-website`,
                transfer: false,
                code: 'not_created_by_this_work',
                reason: expect.stringContaining('no record of creating it'),
            });
            expect(read.identity).not.toHaveBeenCalledWith(ORG, 'awesome-go-website');
        });

        it('keeps it when the id was recorded for ANOTHER name than the one the Work resolves to now', async () => {
            const [, website] = await planClaimRepositoryTransfers(
                work({ websiteRepositoryFullName: `${ORG}/awesome-go-website-0f1e2d3` }),
                reads(),
            );

            expect(website).toMatchObject({ transfer: false, code: 'not_created_by_this_work' });
        });

        it('keeps a reservation (a name recorded, no id: the Work never made it)', async () => {
            const [, website] = await planClaimRepositoryTransfers(
                work({ websiteRepositoryId: null }),
                reads(),
            );

            expect(website).toMatchObject({ transfer: false, code: 'not_created_by_this_work' });
        });
    });

    describe('checks every recorded repository against the database and GitHub', () => {
        it('keeps one another Work names', async () => {
            const [, website] = await planClaimRepositoryTransfers(
                work(),
                reads({ others: { [`${ORG}/awesome-go-website`]: ['w-2', 'w-3'] } }),
            );

            expect(website).toMatchObject({
                transfer: false,
                code: 'named_by_another_work',
                reason: '2 other Work(s) name it',
            });
        });

        it('keeps one GitHub answers with another id or under another name', async () => {
            const plans = await planClaimRepositoryTransfers(
                work(),
                reads({
                    identity: {
                        [`${ORG}/alice-awesome-go`]: {
                            id: '999',
                            fullName: `${ORG}/alice-awesome-go`,
                        },
                        [`${ORG}/awesome-go-website`]: {
                            id: WEBSITE_ID,
                            fullName: 'someone-else/renamed-site',
                        },
                    },
                }),
            );

            expect(plans.map((plan) => [plan.transfer, plan.code])).toEqual([
                [false, 'changed'],
                [false, 'changed'],
            ]);
            expect(plans[1].reason).toContain('someone-else/renamed-site (id 222222)');
        });

        it('keeps one GitHub does not answer', async () => {
            const [data] = await planClaimRepositoryTransfers(
                work(),
                reads({ identity: { [`${ORG}/alice-awesome-go`]: null } }),
            );

            expect(data).toMatchObject({ transfer: false, code: 'not_answered' });
        });

        it('keeps a repository whose read fails, never throws, and never repeats the error message', async () => {
            const plans = await planClaimRepositoryTransfers(
                work(),
                reads({
                    identity: {
                        [`${ORG}/alice-awesome-go`]: httpError(403),
                        [`${ORG}/awesome-go-website`]: httpError(502),
                    },
                }),
            );

            expect(plans.map((plan) => plan.reason)).toEqual([
                'GitHub could not be asked about it (HTTP 403)',
                'GitHub could not be asked about it (HTTP 502)',
            ]);
            expect(plans.every((plan) => plan.code === 'check_failed')).toBe(true);
            expect(JSON.stringify(plans)).not.toContain('token hint');
        });

        it('keeps every repository when the other Works cannot be listed', async () => {
            const read = reads({ others: new Error('connection refused') });

            const plans = await planClaimRepositoryTransfers(work(), read);

            expect(plans.every((plan) => !plan.transfer && plan.code === 'check_failed')).toBe(
                true,
            );
            expect(read.identity).not.toHaveBeenCalled();
        });
    });

    describe('App Work (its Work Repository is the website role)', () => {
        it('transfers the private copy this Work made, by its recorded id, and never a data repository', async () => {
            const read = reads();

            const plans = await planClaimRepositoryTransfers(appWork(), read);

            expect(plans).toEqual([
                {
                    role: 'website',
                    owner: 'alice',
                    repo: 'shop-copy',
                    fullName: 'alice/shop-copy',
                    transfer: true,
                },
            ]);
            expect(read.identity).toHaveBeenCalledTimes(1);
        });

        it('keeps a linked repository', async () => {
            const [plan] = await planClaimRepositoryTransfers(
                appWork({ type: 'app_link', createdByThisWork: false, upstream: undefined }),
                reads(),
            );

            expect(plan).toMatchObject({
                transfer: false,
                reason: 'the platform never created it (a linked repository)',
            });
        });

        it('keeps an adopted fork', async () => {
            const [plan] = await planClaimRepositoryTransfers(
                appWork({ type: 'app_fork', createdByThisWork: false }),
                reads(),
            );

            expect(plan).toMatchObject({
                transfer: false,
                reason: 'this Work did not create that fork (it adopted an existing one)',
            });
        });

        it('keeps a fork this Work made: a fork records no GitHub id to prove it by', async () => {
            const [plan] = await planClaimRepositoryTransfers(
                appWork({ type: 'app_fork', repositoryId: undefined }),
                reads(),
            );

            expect(plan).toMatchObject({
                transfer: false,
                code: 'not_created_by_this_work',
                reason: expect.stringContaining('a fork records none'),
            });
        });

        it('keeps the upstream repository itself', async () => {
            const [plan] = await planClaimRepositoryTransfers(
                appWork({
                    owner: 'acme',
                    repo: 'shop',
                    relatedRepositories: { website: { owner: 'acme', repo: 'shop' } },
                }),
                reads(),
            );

            expect(plan).toMatchObject({
                fullName: 'acme/shop',
                transfer: false,
                reason: 'it is the upstream repository',
            });
        });
    });

    it('lists a repository two roles resolve to once', async () => {
        const plans = await planClaimRepositoryTransfers(
            work({
                sourceRepository: {
                    ...work().sourceRepository!,
                    relatedRepositories: {
                        data: { owner: ORG, repo: 'alice-awesome-go' },
                        website: { owner: ORG, repo: 'alice-awesome-go' },
                    },
                },
            }),
            reads(),
        );

        expect(plans.map((plan) => plan.fullName)).toEqual([`${ORG}/alice-awesome-go`]);
    });

    it('considers nothing for a kind that provisions no repository', async () => {
        const read = reads();

        expect(await planClaimRepositoryTransfers(work({ kind: 'project' }), read)).toEqual([]);
        expect(read.otherWorksNaming).not.toHaveBeenCalled();
        expect(read.identity).not.toHaveBeenCalled();
    });

    it('has a claimant-facing reason for every keep code, none naming a repository', () => {
        for (const reason of Object.values(CLAIM_KEPT_REPOSITORY_REASONS)) {
            expect(reason).toMatch(/\S/);
            expect(reason).not.toMatch(/\//);
        }
    });
});
