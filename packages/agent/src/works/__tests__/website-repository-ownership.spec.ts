import { ConflictException } from '@nestjs/common';
import {
    decideExistingWebsiteRepository,
    decideForwardedWebsiteName,
    decideWebsiteRepositoryDeletion,
    hasWebsiteRepositoryReservation,
    recordedWebsiteRepositoryId,
    uniqueWebsiteRepositoryName,
    websiteRepositoryCheckFailedError,
    websiteRepositoryNotOwnedError,
    websiteRepositoryRenamedError,
    websiteRepositorySharedError,
    websiteRepositoryTakenError,
    type ExistingWebsiteRepositoryReads,
    type OtherWebsiteWork,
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
        userId: 'user-mara',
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

/** The reads of a create that found the repository; by default it shows nothing of this Work. */
function foundReads(
    options: {
        others?: readonly string[] | Error;
        websites?: readonly OtherWebsiteWork[] | Error;
        shared?: boolean;
        identity?: { id: string; fullName: string } | null;
        empty?: boolean | Error;
        sign?: string | null | Error;
        earlier?: string | null | Error;
    } = {},
): ExistingWebsiteRepositoryReads & {
    otherWorksNaming: jest.Mock;
    otherWebsiteWorks: jest.Mock;
    identity: jest.Mock;
    isEmpty: jest.Mock;
    templateSign: jest.Mock;
    earlierWebsite: jest.Mock;
} {
    const answer = <T>(value: T | Error) =>
        jest.fn(async () => {
            if (value instanceof Error) throw value;
            return value;
        });
    return {
        ...reads({ others: options.others, identity: options.identity }),
        otherWebsiteWorks: answer(options.websites ?? []),
        isSharedOrganization: () => options.shared ?? false,
        isEmpty: answer(options.empty ?? false),
        templateSign: answer(options.sign ?? null),
        earlierWebsite: answer(options.earlier ?? null),
    };
}

/** A Work from before the record: nothing recorded, the name derived from its slug. */
const UNRECORDED = { websiteRepositoryFullName: null, websiteRepositoryId: null };

describe('decideExistingWebsiteRepository (a create FOUND the repository)', () => {
    it('reuses it, proven, when GitHub answers the id this Work recorded', async () => {
        await expect(decideExistingWebsiteRepository(work(), foundReads())).resolves.toEqual({
            action: 'reuse',
            proven: true,
        });
    });

    it('fails as a check without an answer when GitHub answers nothing for the recorded website it found', async () => {
        await expect(
            decideExistingWebsiteRepository(work(), foundReads({ identity: null })),
        ).rejects.toMatchObject({ code: 'no answer from GitHub' });
    });

    it('reuses the website the person renamed on GitHub: the recorded id still answers', async () => {
        const decision = await decideExistingWebsiteRepository(work(), {
            ...foundReads(),
            ...reads({ identity: { id: '987654321', fullName: `${ORG}/bakery` } }),
        });

        expect(decision).toEqual({ action: 'reuse', proven: true });
    });

    it('refuses it when GitHub answers another id under the recorded name', async () => {
        const decision = await decideExistingWebsiteRepository(work(), {
            ...foundReads(),
            ...reads({ identity: { id: '222', fullName: `${ORG}/tools-website` } }),
        });

        expect(decision).toMatchObject({ action: 'refuse' });
        expect((decision as { reason: string }).reason).toContain('id 222');
    });

    it('takes a unique name when the reserved name is already taken (never reuses it)', async () => {
        const read = foundReads();

        const decision = await decideExistingWebsiteRepository(
            work({ websiteRepositoryId: null }),
            read,
        );

        expect(decision).toEqual({ action: 'rename' });
        expect(read.otherWorksNaming).not.toHaveBeenCalled();
    });

    it('refuses the website of another Work of this account when this Work has no record', async () => {
        const read = foundReads({
            websites: [{ id: 'w-a', userId: 'user-mara', recordedId: null }],
            sign: 'it holds commit 1a2b3c4 of the template ever-works/directory-web-template',
        });

        const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

        expect(decision).toEqual({ action: 'shared' });
        // Two Works never share one website repository, whatever it holds.
        expect(read.templateSign).not.toHaveBeenCalled();
    });

    it('does not count a Work that only reads the repository or works on its code', async () => {
        const read = foundReads({
            others: ['w-reads-it'],
            websites: [],
            sign: 'it holds commit 1a2b3c4 of the template ever-works/directory-web-template',
        });

        const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

        expect(decision).toMatchObject({ action: 'reuse', proven: false });
        expect(read.otherWorksNaming).not.toHaveBeenCalled();
    });

    it('does not count the website of a Work of another account that recorded nothing', async () => {
        const read = foundReads({
            websites: [{ id: 'w-b', userId: 'user-kenji', recordedId: null }],
            sign: 'it holds commit 1a2b3c4 of the template ever-works/directory-web-template',
        });

        const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

        expect(decision).toMatchObject({ action: 'reuse', proven: false });
        expect(read.identity).not.toHaveBeenCalled();
    });

    it.each([
        ['made it, with the id GitHub answers now', '555', { action: 'shared' }],
        ['recorded another id under that name', '444', { action: 'reuse', proven: false }],
    ])(
        'judges the website of a Work of another account that %s',
        async (_case, recordedId, expected) => {
            const read = foundReads({
                websites: [{ id: 'w-b', userId: 'user-kenji', recordedId }],
                identity: { id: '555', fullName: `${ORG}/tools-website` },
                sign: 'it holds commit 1a2b3c4 of the template ever-works/directory-web-template',
            });

            const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

            expect(decision).toMatchObject(expected);
        },
    );

    it('counts the website of any account in the shared organization', async () => {
        const read = foundReads({
            websites: [{ id: 'w-b', userId: 'user-kenji', recordedId: null }],
            shared: true,
            sign: 'it holds commit 1a2b3c4 of the template ever-works/directory-web-template',
        });

        const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

        expect(decision).toEqual({ action: 'shared' });
    });

    it('takes an empty repository: nobody has anything in it to lose', async () => {
        const read = foundReads({ empty: true });

        const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

        expect(decision).toMatchObject({ action: 'reuse', proven: false });
        expect((decision as { note: string }).note).toContain('it holds no commit of anybody yet');
        expect(read.identity).not.toHaveBeenCalled();
    });

    it('reuses it for a Work from before the record when it holds a commit of the template', async () => {
        const sign = 'it holds commit 1a2b3c4 of the template ever-works/directory-web-template';

        const decision = await decideExistingWebsiteRepository(
            work(UNRECORDED),
            foundReads({ sign }),
        );

        expect(decision).toMatchObject({ action: 'reuse', proven: false });
        expect((decision as { note: string }).note).toContain(sign);
    });

    it('reuses it for a Work from before the record that already had a website, before asking GitHub', async () => {
        const read = foundReads({ earlier: 'an earlier run of this Work finished' });

        const decision = await decideExistingWebsiteRepository(work(UNRECORDED), read);

        expect(decision).toMatchObject({ action: 'reuse', proven: false });
        expect((decision as { note: string }).note).toContain(
            'this Work already had it: an earlier run of this Work finished',
        );
        expect(read.isEmpty).not.toHaveBeenCalled();
        expect(read.templateSign).not.toHaveBeenCalled();
    });

    it('does not take what the Work had before for a repository other than the one it recorded', async () => {
        const read = foundReads({ earlier: 'an earlier run of this Work finished' });
        const moved = work({
            repo: 'tools-site',
            websiteRepositoryFullName: `${ORG}/tools-website`,
            websiteRepositoryId: '987654321',
        });

        const decision = await decideExistingWebsiteRepository(moved, read);

        expect(decision).toEqual({ action: 'taken' });
        expect(read.earlierWebsite).not.toHaveBeenCalled();
    });

    // Develop reused any found repository no other Work named, so a run wrote into somebody's
    // own repository that only had the website's name.
    it('never takes a repository that only shares the name for a Work made in the app', async () => {
        await expect(
            decideExistingWebsiteRepository(work(UNRECORDED), foundReads()),
        ).resolves.toEqual({ action: 'taken' });
    });

    it('gives an imported Work its own name instead of a repository that only shares the name', async () => {
        const imported = work({
            ...UNRECORDED,
            sourceRepository: { owner: 'mara', repo: 'bakeries' },
        });

        await expect(decideExistingWebsiteRepository(imported, foundReads())).resolves.toEqual({
            action: 'rename',
        });
    });

    it.each([
        ['the other Works', { websites: new Error('db down') }, 'db down'],
        [
            'the emptiness',
            { empty: Object.assign(new Error('rate limited'), { status: 429 }) },
            'rate limited',
        ],
        [
            'the template signs',
            { sign: Object.assign(new Error('bad gateway'), { status: 502 }) },
            'bad gateway',
        ],
        ['the earlier website', { earlier: new Error('db down') }, 'db down'],
    ])(
        'lets a failed read of %s fail the create (nothing has been pushed yet)',
        async (_label, options, message) => {
            await expect(
                decideExistingWebsiteRepository(work(UNRECORDED), foundReads(options)),
            ).rejects.toThrow(message);
        },
    );
});

describe('the refusals a found repository answers', () => {
    it('names the repository and both ways out when it only shares the name', () => {
        const error = websiteRepositoryTakenError('mara/bakery-website');

        expect(error).toBeInstanceOf(ConflictException);
        expect(error.getResponse()).toEqual({
            status: 'error',
            code: 'website_repository_taken',
            repository: 'mara/bakery-website',
            message:
                'Website repository mara/bakery-website already exists and holds nothing made for this Work, so nothing was written to it. Rename or move that repository on GitHub, or create this Work again under another name, then run it again.',
        });
    });

    it('names the repository, the reason and both ways out when the record names another one', () => {
        expect(
            websiteRepositoryNotOwnedError(
                'mara/bakery-website',
                'GitHub answers mara/bakery-website (id 999) for it, not the repository this Work created (id 555)',
            ).getResponse(),
        ).toEqual({
            status: 'error',
            code: 'website_repository_not_owned',
            repository: 'mara/bakery-website',
            message:
                "Website repository mara/bakery-website is not this Work's, so nothing was written to it: GitHub answers mara/bakery-website (id 999) for it, not the repository this Work created (id 555). Rename or move that repository on GitHub, or create this Work again under another name, then run it again.",
        });
    });

    it('names the repository and the ways out when it is the website of another Work too', () => {
        expect(websiteRepositorySharedError('mara/bakery-website').getResponse()).toEqual({
            status: 'error',
            code: 'website_repository_shared',
            repository: 'mara/bakery-website',
            message:
                'Website repository mara/bakery-website is also the website of another Work, so nothing was written to it. Delete the other Work if it is yours, or create this Work again under another name, then run it again.',
        });
    });

    it('says a name that leads on to a renamed repository may be renamed back, under a code of its own', () => {
        const error = websiteRepositoryRenamedError(
            'mara/bakery-website',
            "it now leads on to mara/bakery-2025, and this Work has no record of creating it, though it was deployed. If that is this Work's website, rename or move it back to mara/bakery-website, then run this Work again. Otherwise, create this Work again under another name, then run it again",
        );

        expect(error).toBeInstanceOf(ConflictException);
        expect(error.getResponse()).toEqual({
            status: 'error',
            code: 'website_repository_renamed',
            repository: 'mara/bakery-website',
            message:
                "Website repository mara/bakery-website was renamed or moved on GitHub, so nothing was written to it: it now leads on to mara/bakery-2025, and this Work has no record of creating it, though it was deployed. If that is this Work's website, rename or move it back to mara/bakery-website, then run this Work again. Otherwise, create this Work again under another name, then run it again.",
        });
    });

    it('says a check without an answer can be tried again, with a code and never the error text', () => {
        const failure = Object.assign(new Error('secret-bearing URL https://x:token@host'), {
            status: 429,
        });

        const error = websiteRepositoryCheckFailedError('mara/bakery-website', failure);

        expect(error.getStatus()).toBe(503);
        expect(error.getResponse()).toMatchObject({
            code: 'website_repository_check_failed',
            repository: 'mara/bakery-website',
        });
        const message = (error.getResponse() as { message: string }).message;
        expect(message).toBe(
            'Whether website repository mara/bakery-website belongs to this Work could not be checked (HTTP 429), so nothing was written to it. Run it again in a few minutes.',
        );
        expect(message).not.toContain('token');
    });
});

describe('decideForwardedWebsiteName (GitHub answers the name under another one)', () => {
    const TARGET = { owner: ORG, repo: 'tools-website', fullName: `${ORG}/tools-website` };
    const MOVED = `${ORG}/tools-old`;
    const PAST = 'a run of this Work finished before website repositories were recorded';
    const OTHER_WORK = { id: 'w-a', userId: 'user-mara', recordedId: null };
    const IMPORTED = { sourceRepository: {} };

    it('follows the website this Work recorded to the name the person gave it', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            TARGET,
            MOVED,
            foundReads({ identity: { id: '987654321', fullName: MOVED } }),
        );

        expect(decision).toEqual({ action: 'follow', id: '987654321' });
    });

    it('frees the name when the repository it leads to is not the recorded one', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            TARGET,
            MOVED,
            foundReads({ identity: { id: '555', fullName: MOVED } }),
        );

        expect(decision).toEqual({ action: 'create' });
    });

    it('keeps a name that is the website of another Work, which a repository made there would cut off', async () => {
        const decision = await decideForwardedWebsiteName(
            work(),
            TARGET,
            MOVED,
            foundReads({ identity: { id: '555', fullName: MOVED }, websites: [OTHER_WORK] }),
        );

        expect(decision).toEqual({ action: 'shared' });
    });

    it('gives a name the Work reserved and has not made yet its unique name, as for a taken name', async () => {
        const read = foundReads();
        const decision = await decideForwardedWebsiteName(
            work({ websiteRepositoryId: null }),
            TARGET,
            MOVED,
            read,
        );

        expect(decision).toEqual({ action: 'rename' });
        expect(read.identity).not.toHaveBeenCalled();
    });

    describe('for a Work with no record at all', () => {
        it('asks for the other Works first', async () => {
            const read = foundReads({ websites: [OTHER_WORK], earlier: PAST });
            const decision = await decideForwardedWebsiteName(
                work(UNRECORDED),
                TARGET,
                MOVED,
                read,
            );

            expect(decision).toEqual({ action: 'shared' });
            expect(read.earlierWebsite).not.toHaveBeenCalled();
        });

        it('stops a Work that had a website, and says how to get it back', async () => {
            const decision = await decideForwardedWebsiteName(
                work({ ...UNRECORDED, ...IMPORTED }),
                TARGET,
                MOVED,
                foundReads({ earlier: PAST }),
            );

            expect(decision).toEqual({
                action: 'renameBack',
                reason: `it now leads on to ${MOVED}, and this Work has no record of creating it, though ${PAST}. If that is this Work's website, rename or move it back to ${ORG}/tools-website, then run this Work again. Otherwise, create this Work again under another name, then run it again`,
            });
        });

        it('gives an imported Work that never had a website its unique name', async () => {
            const decision = await decideForwardedWebsiteName(
                work({ ...UNRECORDED, ...IMPORTED }),
                TARGET,
                MOVED,
                foundReads(),
            );

            expect(decision).toEqual({ action: 'rename' });
        });

        it('makes the website of a Work made in the app under the name left free', async () => {
            const decision = await decideForwardedWebsiteName(
                work(UNRECORDED),
                TARGET,
                MOVED,
                foundReads(),
            );

            expect(decision).toEqual({ action: 'create' });
        });
    });

    it('does not count the past of a Work recorded under another name, where that past happened', async () => {
        const read = foundReads({ earlier: PAST });
        const decision = await decideForwardedWebsiteName(
            work(),
            { owner: ORG, repo: 'tools-website-0f1e2d3', fullName: `${ORG}/tools-website-0f1e2d3` },
            MOVED,
            read,
        );

        expect(decision).toEqual({ action: 'create' });
        expect(read.earlierWebsite).not.toHaveBeenCalled();
    });

    it('fails as a check without an answer when GitHub does not say which repository the name leads to', async () => {
        await expect(
            decideForwardedWebsiteName(work(), TARGET, MOVED, foundReads({ identity: null })),
        ).rejects.toMatchObject({ code: 'no answer from GitHub' });
    });

    it('fails loudly when GitHub cannot be asked', async () => {
        const failure = Object.assign(new Error('rate limited'), { status: 403 });
        const read = { ...foundReads(), identity: jest.fn().mockRejectedValue(failure) };

        await expect(decideForwardedWebsiteName(work(), TARGET, MOVED, read)).rejects.toBe(failure);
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
            repository: `${ORG}/tools-website`,
            message: expect.stringContaining(`${ORG}/tools-website is not this Work's`),
        });
    });
});
