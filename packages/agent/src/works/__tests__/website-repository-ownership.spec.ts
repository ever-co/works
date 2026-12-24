import { ConflictException } from '@nestjs/common';
import {
    decideExistingWebsiteRepository,
    decideForwardedWebsiteName,
    decideWebsiteRepositoryDeletion,
    hasWebsiteRepositoryReservation,
    recordedWebsiteRepositoryId,
    uniqueWebsiteRepositoryName,
    websiteRecordedUnderAnotherName,
    websiteRepositoryNotOwnedError,
    type WebsiteRepositoryOwner,
    type WebsiteRepositoryOwnershipReads,
} from '../website-repository-ownership';

/**
 * Website repository ownership: the keep/delete decision of the Work delete and the reuse
 * decision of the website create. Managed storage keeps every account's repositories, of
 * every environment, in one org, and `<slug>-website` is shared by every Work with that slug:
 * a repository is this Work's only when this Work recorded making it. Every read is a mock.
 */

const ORG = 'ever-works-cloud';
const WORK_ID = '0f1e2d3c-4b5a-4968-8776-655443322110';

function work(
    overrides: Partial<WebsiteRepositoryOwner> & { repo?: string } = {},
): WebsiteRepositoryOwner {
    const repo = overrides.repo ?? 'tools-website';
    return {
        id: WORK_ID,
        websiteRepositoryFullName: `${ORG}/tools-website`,
        websiteRepositoryId: '987654321',
        getRepoOwner: () => ORG,
        getWebsiteRepo: () => repo,
        ...overrides,
    };
}

function reads(
    options: {
        others?: readonly string[] | Error;
        identity?: { id: string; fullName: string } | null | Error;
    } = {},
): WebsiteRepositoryOwnershipReads & {
    otherWorksNaming: jest.Mock;
    identity: jest.Mock;
} {
    const others = options.others ?? [];
    const identity =
        options.identity === undefined
            ? { id: '987654321', fullName: `${ORG}/tools-website` }
            : options.identity;
    return {
        otherWorksNaming: jest.fn(async () => {
            if (others instanceof Error) throw others;
            return others;
        }),
        identity: jest.fn(async () => {
            if (identity instanceof Error) throw identity;
            return identity;
        }),
    };
}

describe('decideWebsiteRepositoryDeletion', () => {
    it('deletes when the id recorded for that name still answers under that name and no other Work names it', async () => {
        const read = reads();

        const decision = await decideWebsiteRepositoryDeletion(work(), read);

        expect(decision).toEqual({
            remove: true,
            target: { owner: ORG, repo: 'tools-website', fullName: `${ORG}/tools-website` },
        });
        expect(read.otherWorksNaming).toHaveBeenCalledWith(ORG, 'tools-website');
        expect(read.identity).toHaveBeenCalledWith(ORG, 'tools-website');
    });

    it('compares names case-insensitively, as GitHub does', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work({ websiteRepositoryFullName: 'Ever-Works-Cloud/Tools-Website' }),
            reads({ identity: { id: '987654321', fullName: 'ever-works-cloud/TOOLS-website' } }),
        );

        expect(decision.remove).toBe(true);
    });

    it('keeps a repository GitHub answers with ANOTHER id (replaced by another repository of that name)', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work(),
            reads({ identity: { id: '111', fullName: `${ORG}/tools-website` } }),
        );

        expect(decision.remove).toBe(false);
        expect(decision.reason).toContain('id 111');
        expect(decision.reason).toContain('not the repository this Work created (id 987654321)');
    });

    it('keeps a repository GitHub answers under ANOTHER name (renamed or transferred)', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work(),
            reads({ identity: { id: '987654321', fullName: 'someone-else/tools-website' } }),
        );

        expect(decision.remove).toBe(false);
        expect(decision.reason).toContain('someone-else/tools-website');
    });

    it('keeps a repository with no recorded id (every Work from before the record) and asks nothing', async () => {
        const read = reads();

        const decision = await decideWebsiteRepositoryDeletion(
            work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            read,
        );

        expect(decision.remove).toBe(false);
        expect(decision.reason).toContain('no record of creating it');
        expect(read.otherWorksNaming).not.toHaveBeenCalled();
        expect(read.identity).not.toHaveBeenCalled();
    });

    it('keeps a reserved name that was never created (a name, no id)', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work({ websiteRepositoryId: null }),
            reads(),
        );

        expect(decision.remove).toBe(false);
    });

    it('keeps the repository when the id was recorded for ANOTHER name than the Work resolves to now', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work({ repo: 'tools-website-v2' }),
            reads({ identity: { id: '987654321', fullName: `${ORG}/tools-website-v2` } }),
        );

        expect(decision.remove).toBe(false);
        expect(decision.target.fullName).toBe(`${ORG}/tools-website-v2`);
    });

    it('keeps an id that is not a GitHub id', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work({ websiteRepositoryId: 'R_kgDOabc' }),
            reads(),
        );

        expect(decision.remove).toBe(false);
    });

    it('keeps a repository another Work of this database names, before asking GitHub', async () => {
        const read = reads({ others: ['w-other-account'] });

        const decision = await decideWebsiteRepositoryDeletion(work(), read);

        expect(decision).toMatchObject({ remove: false, reason: '1 other Work(s) name it' });
        expect(read.identity).not.toHaveBeenCalled();
    });

    it('keeps the repository when the other Works cannot be listed', async () => {
        const decision = await decideWebsiteRepositoryDeletion(
            work(),
            reads({ others: Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }) }),
        );

        expect(decision.remove).toBe(false);
        expect(decision.reason).toBe('the other Works naming it could not be listed (ECONNRESET)');
    });

    it('keeps the repository when GitHub cannot be asked, and never repeats the error message', async () => {
        const failure = Object.assign(new Error('API rate limit exceeded for token ghp_x'), {
            status: 403,
        });

        const decision = await decideWebsiteRepositoryDeletion(
            work(),
            reads({ identity: failure }),
        );

        expect(decision.remove).toBe(false);
        expect(decision.reason).toBe('GitHub could not be asked about it (HTTP 403)');
        expect(decision.reason).not.toContain('ghp_');
    });

    it('keeps the repository when GitHub does not answer it (already gone, or not readable)', async () => {
        const decision = await decideWebsiteRepositoryDeletion(work(), reads({ identity: null }));

        expect(decision.remove).toBe(false);
        expect(decision.reason).toContain('GitHub does not answer it');
    });
});

describe('decideExistingWebsiteRepository (a create FOUND the repository)', () => {
    it('reuses it, proven, when GitHub answers the id this Work recorded', async () => {
        await expect(decideExistingWebsiteRepository(work(), reads())).resolves.toEqual({
            action: 'reuse',
            proven: true,
        });
    });

    it('refuses it when GitHub answers another id under the recorded name', async () => {
        const decision = await decideExistingWebsiteRepository(
            work(),
            reads({ identity: { id: '222', fullName: `${ORG}/tools-website` } }),
        );

        expect(decision).toMatchObject({ action: 'refuse' });
        expect((decision as { reason: string }).reason).toContain('id 222');
    });

    it('takes a unique name when the reserved name is already taken (never reuses it)', async () => {
        const read = reads();

        const decision = await decideExistingWebsiteRepository(
            work({ websiteRepositoryId: null }),
            read,
        );

        expect(decision).toEqual({ action: 'rename' });
        expect(read.otherWorksNaming).not.toHaveBeenCalled();
    });

    it('refuses a repository another Work names when this Work has no record', async () => {
        const decision = await decideExistingWebsiteRepository(
            work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            reads({ others: ['w-a', 'w-b'] }),
        );

        expect(decision).toEqual({
            action: 'refuse',
            reason: 'it already exists and 2 other Work(s) name it',
        });
    });

    it('reuses it unproven, as before, for a Work from before the record when no other Work names it', async () => {
        const read = reads();

        const decision = await decideExistingWebsiteRepository(
            work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            read,
        );

        expect(decision).toMatchObject({ action: 'reuse', proven: false });
        expect(read.identity).not.toHaveBeenCalled();
    });

    it('lets a failed read fail the create (nothing has been pushed yet)', async () => {
        await expect(
            decideExistingWebsiteRepository(
                work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
                reads({ others: new Error('db down') }),
            ),
        ).rejects.toThrow('db down');
    });
});

describe('decideForwardedWebsiteName (GitHub answers the name under another one)', () => {
    const TARGET = { owner: ORG, repo: 'tools-website', fullName: `${ORG}/tools-website` };
    const MOVED = `${ORG}/tools-old`;

    it('follows the website this Work recorded to the name the person gave it', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            TARGET,
            MOVED,
            reads({ identity: { id: '987654321', fullName: MOVED } }),
        );

        expect(decision).toEqual({ action: 'follow', id: '987654321' });
    });

    it('frees the name when the repository it leads to is not the recorded one', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            TARGET,
            MOVED,
            reads({ identity: { id: '555', fullName: MOVED } }),
        );

        expect(decision).toEqual({ action: 'create' });
    });

    it('gives a name the Work reserved and has not made yet its unique name, as for a taken name', async () => {
        const identity = reads();
        const decision = await decideForwardedWebsiteName(
            work({ websiteRepositoryId: null }),
            TARGET,
            MOVED,
            identity,
        );

        expect(decision).toEqual({ action: 'rename' });
        expect(identity.identity).not.toHaveBeenCalled();
    });

    it('refuses for a Work with no record at all, and says how to get its own website back', async () => {
        const identity = reads();
        const decision = await decideForwardedWebsiteName(
            work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            TARGET,
            MOVED,
            identity,
        );

        expect(decision).toEqual({
            action: 'refuse',
            reason: `GitHub leads that name on to ${MOVED}, which was renamed or moved, and this Work has no record of creating it. If that is this Work's website, rename it back to tools-website, then run this Work again`,
        });
        expect(identity.identity).not.toHaveBeenCalled();
    });

    it('refuses for a record of another name: the unique name a Work did not record', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            { owner: ORG, repo: 'tools-website-0f1e2d3', fullName: `${ORG}/tools-website-0f1e2d3` },
            MOVED,
            reads(),
        );

        expect(decision).toMatchObject({ action: 'refuse' });
    });

    it('refuses when GitHub does not say which repository the name leads to', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            TARGET,
            MOVED,
            reads({ identity: null }),
        );

        expect(decision).toEqual({
            action: 'refuse',
            reason: `GitHub leads that name on to ${MOVED} and does not say which repository that is`,
        });
    });

    it('fails loudly when GitHub cannot be asked', async () => {
        const failure = Object.assign(new Error('rate limited'), { status: 403 });

        await expect(
            decideForwardedWebsiteName(work(), TARGET, MOVED, reads({ identity: failure })),
        ).rejects.toBe(failure);
    });
});

describe('record helpers', () => {
    it('reads the recorded id only for the name the Work resolves to now', () => {
        expect(recordedWebsiteRepositoryId(work())).toBe('987654321');
        expect(recordedWebsiteRepositoryId(work({ repo: 'other-website' }))).toBeNull();
        expect(recordedWebsiteRepositoryId(work({ websiteRepositoryId: '  ' }))).toBeNull();
    });

    it('knows a reservation: a name recorded for the target and no id', () => {
        expect(hasWebsiteRepositoryReservation(work({ websiteRepositoryId: null }))).toBe(true);
        expect(hasWebsiteRepositoryReservation(work())).toBe(false);
        expect(
            hasWebsiteRepositoryReservation(
                work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            ),
        ).toBe(false);
    });

    it('names the website recorded under another account or name than the Work resolves to', () => {
        expect(websiteRecordedUnderAnotherName(work({ repo: 'tools-2025' }))).toBe(
            `${ORG}/tools-website`,
        );
        expect(websiteRecordedUnderAnotherName(work({ getRepoOwner: () => 'mara-lind' }))).toBe(
            `${ORG}/tools-website`,
        );
    });

    it('names none for the website the Work resolves to, a reserved name or no record', () => {
        expect(websiteRecordedUnderAnotherName(work())).toBeNull();
        expect(
            websiteRecordedUnderAnotherName(
                work({ websiteRepositoryFullName: `${ORG}/TOOLS-website` }),
            ),
        ).toBeNull();
        expect(
            websiteRecordedUnderAnotherName(
                work({ repo: 'tools-2025', websiteRepositoryId: null }),
            ),
        ).toBeNull();
        expect(
            websiteRecordedUnderAnotherName(
                work({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            ),
        ).toBeNull();
    });

    it('builds the unique name from the Work id, within GitHub’s 100 characters', () => {
        expect(uniqueWebsiteRepositoryName('tools-website', WORK_ID)).toBe('tools-website-0f1e2d3');
        const long = uniqueWebsiteRepositoryName(`${'a'.repeat(95)}-website`, WORK_ID);
        expect(long).toHaveLength(100);
        expect(long.endsWith('-0f1e2d3')).toBe(true);
    });

    it('answers a coded 409 naming the repository', () => {
        const error = websiteRepositoryNotOwnedError(`${ORG}/tools-website`, 'it is not');

        expect(error).toBeInstanceOf(ConflictException);
        expect(error.getResponse()).toMatchObject({
            code: 'website_repository_not_owned',
            message: expect.stringContaining(`${ORG}/tools-website is not this Work's`),
        });
    });
});
