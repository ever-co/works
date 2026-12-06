jest.mock('@ever-works/agent/services', () => ({}));
jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/facades', () => ({}));
jest.mock('@ever-works/agent/entities', () => ({
    INVITATION_ROLE_OWNER_CLAIM: 'owner-claim',
    WorkMemberRole: {
        OWNER: 'owner',
        MANAGER: 'manager',
        EDITOR: 'editor',
        VIEWER: 'viewer',
    },
}));
jest.mock('../auth', () => ({
    AuthService: class {},
    AuthSessionGuard: class {},
    CurrentUser: () => () => undefined,
}));
jest.mock('../auth/decorators/public.decorator', () => ({
    Public: () => () => undefined,
}));

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ClaimController } from './claim.controller';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import type { WorkInvitationService } from '@ever-works/agent/services';
import type {
    AuthAccountRepository,
    WorkMemberRepository,
    WorkRepository,
} from '@ever-works/agent/database';
import type { GitFacadeService } from '@ever-works/agent/facades';
import type { AuthService } from '../auth';

const TOKEN = 'a'.repeat(64);
const ORG = 'ever-works-cloud';
const DATA_ID = '111111';
const WEBSITE_ID = '222222';

type Role = 'data' | 'work' | 'website';

/**
 * A Work as `WorkRepository.findById` hands it over: an entity with `getRepoOwner` /
 * `getDataRepo` / `getWebsiteRepo`, resolving exactly as `Work.getRelatedRepository` does
 * (the recorded role, else the `owner` column and the slug-derived default name).
 *
 * The default is a managed (Ever Works Git) Directory Work that recorded both
 * repositories it made: its data repository `alice-awesome-go` (with GitHub's id, as
 * `sourceRepository.repositoryId`) and its website repository `awesome-go-website`
 * (`websiteRepositoryFullName` + `websiteRepositoryId`).
 */
function claimWork(over: Record<string, unknown> = {}): any {
    const work: any = {
        id: 'w-1',
        name: 'Awesome Go',
        userId: 'user-1',
        gitProvider: 'github',
        owner: ORG,
        slug: 'awesome-go',
        kind: 'directory',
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
            relatedRepositories: {
                data: { owner: ORG, repo: 'alice-awesome-go' },
                work: { owner: ORG, repo: 'alice-awesome-go' },
            },
        },
        ...over,
    };
    const related = (role: Role) => work.sourceRepository?.relatedRepositories?.[role];
    work.getRepoOwner = (role: Role = 'data') => related(role)?.owner || work.owner || '';
    work.getDataRepo = () => related('data')?.repo || `${work.slug}-data`;
    work.getWebsiteRepo = () => related('website')?.repo || `${work.slug}-website`;
    work.getMainRepo = () => related('work')?.repo || work.slug;
    return work;
}

/** GitHub as it stands: each repository of the default Work answers the id recorded for it. */
const GITHUB: Record<string, { id: string; fullName: string }> = {
    [`${ORG}/alice-awesome-go`]: { id: DATA_ID, fullName: `${ORG}/alice-awesome-go` },
    [`${ORG}/awesome-go-website`]: { id: WEBSITE_ID, fullName: `${ORG}/awesome-go-website` },
};

function makeInvitation(over: Record<string, unknown> = {}): any {
    return {
        id: 'inv-1',
        workId: 'w-1',
        role: 'manager',
        email: 'a@example.com',
        tokenExpiresAt: new Date('2099-01-01'),
        invitedById: 'user-1',
        status: 'pending',
        metadata: null,
        ...over,
    };
}

describe('ClaimController', () => {
    const auth: AuthenticatedUser = { userId: 'auth-2' } as any;
    const claimant = { id: 'user-2', username: 'avelino' };

    let invitations: {
        findConsumable: jest.Mock;
        tryAccept: jest.Mock;
        setTransferState: jest.Mock;
    };
    let workRepo: { findById: jest.Mock; findOtherWorksResolvingToRepository: jest.Mock };
    let memberRepo: { findMember: jest.Mock; addMember: jest.Mock };
    let authAccountRepo: { findProviderAccountsByUserId: jest.Mock };
    let authService: { getUser: jest.Mock };
    let gitFacade: { transferRepository: jest.Mock; getRepositoryIdentity: jest.Mock };
    let controller: ClaimController;

    beforeEach(() => {
        invitations = {
            findConsumable: jest.fn(),
            tryAccept: jest.fn().mockResolvedValue(true),
            setTransferState: jest.fn().mockResolvedValue(undefined),
        };
        workRepo = {
            findById: jest.fn().mockResolvedValue(claimWork()),
            findOtherWorksResolvingToRepository: jest.fn().mockResolvedValue([]),
        };
        memberRepo = {
            findMember: jest.fn().mockResolvedValue(null),
            addMember: jest.fn().mockResolvedValue(undefined),
        };
        authAccountRepo = { findProviderAccountsByUserId: jest.fn().mockResolvedValue([]) };
        authService = { getUser: jest.fn().mockResolvedValue(claimant) };
        gitFacade = {
            transferRepository: jest.fn().mockResolvedValue({
                status: 'pending_recipient_acceptance',
                providerAcceptanceUrl: 'https://github.com/avelino',
            }),
            getRepositoryIdentity: jest.fn(
                async (owner: string, repo: string) => GITHUB[`${owner}/${repo}`] ?? null,
            ),
        };

        controller = new ClaimController(
            invitations as unknown as WorkInvitationService,
            workRepo as unknown as WorkRepository,
            memberRepo as unknown as WorkMemberRepository,
            authAccountRepo as unknown as AuthAccountRepository,
            authService as unknown as AuthService,
            gitFacade as unknown as GitFacadeService,
        );
    });

    afterEach(() => jest.restoreAllMocks());

    describe('preview', () => {
        it('returns work info without consuming the token', async () => {
            invitations.findConsumable.mockResolvedValue(
                makeInvitation({ metadata: { expectedProviderUsername: 'avelino' } }),
            );

            const result = await controller.preview(TOKEN);

            expect(invitations.findConsumable).toHaveBeenCalledWith(TOKEN);
            expect(invitations.tryAccept).not.toHaveBeenCalled();
            expect(result.workName).toBe('Awesome Go');
            expect(result.role).toBe('manager');
            expect(result.expectedProviderUsername).toBe('avelino');
        });

        it('returns null expectedProviderUsername when metadata is empty', async () => {
            invitations.findConsumable.mockResolvedValue(makeInvitation());
            const result = await controller.preview(TOKEN);
            expect(result.expectedProviderUsername).toBeNull();
        });

        it('throws BadRequest when the underlying work disappeared', async () => {
            invitations.findConsumable.mockResolvedValue(makeInvitation());
            workRepo.findById.mockResolvedValue(null);
            await expect(controller.preview(TOKEN)).rejects.toBeInstanceOf(BadRequestException);
        });

        it('treats null token as empty string for the service call', async () => {
            invitations.findConsumable.mockResolvedValue(makeInvitation());
            await controller.preview(undefined as unknown as string);
            expect(invitations.findConsumable).toHaveBeenCalledWith('');
        });
    });

    describe('accept — member role', () => {
        beforeEach(() => {
            invitations.findConsumable.mockResolvedValue(makeInvitation({ role: 'manager' }));
        });

        it('creates a WorkMember row and returns transferStatus=not_required', async () => {
            const result = await controller.accept(auth, { token: TOKEN });
            expect(invitations.tryAccept).toHaveBeenCalledWith('inv-1', 'user-2');
            expect(memberRepo.addMember).toHaveBeenCalledWith('w-1', 'user-2', 'manager', 'user-1');
            expect(result).toEqual({
                invitationId: 'inv-1',
                workId: 'w-1',
                role: 'manager',
                transferStatus: 'not_required',
            });
        });

        it('rejects when claimant is already the work owner', async () => {
            workRepo.findById.mockResolvedValue({ id: 'w-1', userId: 'user-2', name: 'X' });
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                BadRequestException,
            );
            expect(memberRepo.addMember).not.toHaveBeenCalled();
        });

        it('rejects when the claimant is already a member', async () => {
            memberRepo.findMember.mockResolvedValue({ id: 'm-99' });
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                BadRequestException,
            );
            expect(invitations.tryAccept).not.toHaveBeenCalled();
        });

        it('rejects when CAS-accept fails (someone else beat us)', async () => {
            invitations.tryAccept.mockResolvedValue(false);
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                BadRequestException,
            );
            expect(memberRepo.addMember).not.toHaveBeenCalled();
        });

        it('rejects unknown role', async () => {
            invitations.findConsumable.mockResolvedValue(
                makeInvitation({ role: 'unknown-role' as never }),
            );
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                BadRequestException,
            );
        });
    });

    describe('accept — owner-claim', () => {
        beforeEach(() => {
            invitations.findConsumable.mockResolvedValue(
                makeInvitation({
                    role: 'owner-claim',
                    metadata: { expectedProviderUsername: 'avelino' },
                }),
            );
        });

        it('accepts, transfers each repository the Work recorded making (by its recorded name), returns acceptance URL', async () => {
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'avelino' },
            ]);

            const result = await controller.accept(auth, { token: TOKEN });

            expect(invitations.tryAccept).toHaveBeenCalledWith('inv-1', 'user-2');
            expect(gitFacade.transferRepository).toHaveBeenCalledTimes(2);
            expect(gitFacade.transferRepository).toHaveBeenNthCalledWith(
                1,
                ORG,
                'alice-awesome-go',
                { newOwner: 'avelino' },
                { providerId: 'github', userId: 'user-1' },
            );
            expect(gitFacade.transferRepository).toHaveBeenNthCalledWith(
                2,
                ORG,
                'awesome-go-website',
                { newOwner: 'avelino' },
                { providerId: 'github', userId: 'user-1' },
            );
            expect(invitations.setTransferState).toHaveBeenCalledWith(
                'inv-1',
                expect.objectContaining({
                    status: 'pending_recipient_acceptance',
                    repoTransfers: expect.arrayContaining([
                        expect.objectContaining({
                            owner: ORG,
                            repo: 'alice-awesome-go',
                            status: 'pending_recipient_acceptance',
                        }),
                        expect.objectContaining({
                            owner: ORG,
                            repo: 'awesome-go-website',
                            status: 'pending_recipient_acceptance',
                        }),
                    ]),
                }),
            );
            expect(memberRepo.addMember).not.toHaveBeenCalled();
            expect(result).toEqual({
                invitationId: 'inv-1',
                workId: 'w-1',
                role: 'owner-claim',
                transferStatus: 'pending_recipient_acceptance',
                providerAcceptanceUrl: 'https://github.com/avelino',
                repoTransfers: [
                    expect.objectContaining({ owner: ORG, repo: 'alice-awesome-go' }),
                    expect.objectContaining({ owner: ORG, repo: 'awesome-go-website' }),
                ],
            });
        });

        it('reports status=completed when every plugin call returns completed', async () => {
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'avelino' },
            ]);
            gitFacade.transferRepository.mockResolvedValue({ status: 'completed' });

            const result = await controller.accept(auth, { token: TOKEN });
            expect(result.transferStatus).toBe('completed');
        });

        it('reports status=failed when every repo call throws (e.g., 404 / no permission)', async () => {
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'avelino' },
            ]);
            gitFacade.transferRepository.mockRejectedValue(new Error('Not Found'));

            const result = await controller.accept(auth, { token: TOKEN });
            expect(result.transferStatus).toBe('failed');
            expect(invitations.setTransferState).toHaveBeenCalledWith(
                'inv-1',
                expect.objectContaining({
                    status: 'failed',
                    repoTransfers: [
                        expect.objectContaining({
                            repo: 'alice-awesome-go',
                            status: 'failed',
                            error: 'Not Found',
                        }),
                        expect.objectContaining({ repo: 'awesome-go-website', status: 'failed' }),
                    ],
                }),
            );
            // The provider's error text stays in the stored state; the claimant's response
            // lists the repository and its status only.
            expect(result.repoTransfers).toEqual([
                { owner: ORG, repo: 'alice-awesome-go', status: 'failed' },
                { owner: ORG, repo: 'awesome-go-website', status: 'failed' },
            ]);
        });

        it('falls back to pending without repoTransfers when work.owner is missing (operator-assisted)', async () => {
            workRepo.findById.mockResolvedValue({
                id: 'w-1',
                name: 'Awesome Go',
                userId: 'user-1',
                gitProvider: 'github',
                slug: 'awesome-go',
                // no owner
            });
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'avelino' },
            ]);

            const result = await controller.accept(auth, { token: TOKEN });
            expect(gitFacade.transferRepository).not.toHaveBeenCalled();
            expect(result.transferStatus).toBe('pending_recipient_acceptance');
        });

        it('treats GitFacadeError (e.g., plugin lacks transferRepository) as failure but still records claim', async () => {
            workRepo.findById.mockResolvedValue(claimWork({ name: 'X', gitProvider: 'gitlab' }));
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'gitlab', username: 'avelino' },
            ]);
            gitFacade.transferRepository.mockRejectedValue(
                new Error('Transfer repository not supported by this provider'),
            );

            const result = await controller.accept(auth, { token: TOKEN });
            expect(invitations.tryAccept).toHaveBeenCalled();
            expect(result.transferStatus).toBe('failed');
        });

        it('matches case-insensitively and trims whitespace', async () => {
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: '  Avelino  ' },
            ]);
            await expect(controller.accept(auth, { token: TOKEN })).resolves.toBeDefined();
        });

        it('rejects when no connected provider account matches the expected login', async () => {
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'someone-else' },
            ]);
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                ForbiddenException,
            );
            expect(invitations.tryAccept).not.toHaveBeenCalled();
        });

        it('only considers accounts whose providerId matches work.gitProvider when set', async () => {
            // GitHub user has bitbucket account with matching name → ignored.
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'bitbucket', username: 'avelino' },
            ]);
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                ForbiddenException,
            );
        });

        it('matches across providers if work.gitProvider is null (multi-provider fallback)', async () => {
            workRepo.findById.mockResolvedValue({
                id: 'w-1',
                name: 'X',
                userId: 'user-1',
                gitProvider: undefined,
            });
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'gitlab', username: 'avelino' },
            ]);
            await expect(controller.accept(auth, { token: TOKEN })).resolves.toBeDefined();
        });

        it('rejects when expectedProviderUsername is missing from metadata', async () => {
            invitations.findConsumable.mockResolvedValue(
                makeInvitation({ role: 'owner-claim', metadata: null }),
            );
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                BadRequestException,
            );
        });

        it('rejects when CAS-accept fails', async () => {
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'avelino' },
            ]);
            invitations.tryAccept.mockResolvedValue(false);
            await expect(controller.accept(auth, { token: TOKEN })).rejects.toBeInstanceOf(
                BadRequestException,
            );
            expect(invitations.setTransferState).not.toHaveBeenCalled();
        });
    });

    /**
     * The claim hands repositories to the claimant for good, with the Work owner's credential.
     * A website repository name is derived from the slug (`<slug>-website`), a slug is unique
     * per account only, and a managed Work's repositories share one GitHub org with every
     * other account's: a derived name can be ANOTHER Work's repository. So the claim transfers
     * only what this Work provably made, by the name it recorded, and keeps everything else
     * where it is — saying so, without failing the claim.
     */
    describe('accept — owner-claim transfers only repositories provably this Work’s', () => {
        beforeEach(() => {
            invitations.findConsumable.mockResolvedValue(
                makeInvitation({
                    role: 'owner-claim',
                    metadata: { expectedProviderUsername: 'avelino' },
                }),
            );
            authAccountRepo.findProviderAccountsByUserId.mockResolvedValue([
                { providerId: 'github', username: 'avelino' },
            ]);
        });

        const transferred = () =>
            gitFacade.transferRepository.mock.calls.map(([owner, repo]) => `${owner}/${repo}`);

        it('never transfers a derived <slug>-data / <slug>-website: the recorded names, after GitHub answers the recorded ids', async () => {
            await controller.accept(auth, { token: TOKEN });

            expect(transferred()).toEqual([`${ORG}/alice-awesome-go`, `${ORG}/awesome-go-website`]);
            expect(transferred()).not.toContain(`${ORG}/awesome-go-data`);
            // Read with the credential the transfer uses (the Work owner's), never another.
            expect(gitFacade.getRepositoryIdentity).toHaveBeenCalledWith(ORG, 'alice-awesome-go', {
                providerId: 'github',
                userId: 'user-1',
            });
            expect(workRepo.findOtherWorksResolvingToRepository).toHaveBeenCalledWith(
                ORG,
                'awesome-go-website',
                'w-1',
            );
        });

        it('keeps a <slug>-website this Work has no record of making (another account’s Work may use it), and says so', async () => {
            workRepo.findById.mockResolvedValue(
                claimWork({ websiteRepositoryFullName: null, websiteRepositoryId: null }),
            );
            const warn = jest.spyOn((controller as any).logger, 'warn').mockImplementation();

            const result = await controller.accept(auth, { token: TOKEN });

            expect(transferred()).toEqual([`${ORG}/alice-awesome-go`]);
            expect(result.transferStatus).toBe('pending_recipient_acceptance');
            expect(result.repoTransfers).toEqual([
                expect.objectContaining({
                    repo: 'alice-awesome-go',
                    status: 'pending_recipient_acceptance',
                }),
                expect.objectContaining({
                    owner: ORG,
                    repo: 'awesome-go-website',
                    status: 'kept',
                    reason: 'nothing records this Work creating it, so it may not be this Work’s repository',
                }),
            ]);
            expect(invitations.setTransferState).toHaveBeenCalledWith(
                'inv-1',
                expect.objectContaining({
                    repoTransfers: expect.arrayContaining([
                        expect.objectContaining({ repo: 'awesome-go-website', status: 'kept' }),
                    ]),
                }),
            );
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain(`kept ${ORG}/awesome-go-website`);
            expect(warn.mock.calls[0][0]).toContain('no record of creating it');
        });

        it('keeps a repository another Work of this database names', async () => {
            workRepo.findOtherWorksResolvingToRepository.mockImplementation(
                async (_owner: string, repo: string) =>
                    repo === 'awesome-go-website' ? ['w-2'] : [],
            );

            const result = await controller.accept(auth, { token: TOKEN });

            expect(transferred()).toEqual([`${ORG}/alice-awesome-go`]);
            expect(result.repoTransfers).toContainEqual(
                expect.objectContaining({
                    repo: 'awesome-go-website',
                    status: 'kept',
                    reason: 'another Work uses it',
                }),
            );
        });

        it('keeps a repository GitHub answers with ANOTHER id under that name (replaced, renamed or transferred)', async () => {
            gitFacade.getRepositoryIdentity.mockImplementation(
                async (owner: string, repo: string) =>
                    repo === 'alice-awesome-go'
                        ? { id: '999', fullName: 'someone-else/their-private-repo' }
                        : (GITHUB[`${owner}/${repo}`] ?? null),
            );
            const warn = jest.spyOn((controller as any).logger, 'warn').mockImplementation();

            const result = await controller.accept(auth, { token: TOKEN });

            expect(transferred()).toEqual([`${ORG}/awesome-go-website`]);
            expect(result.repoTransfers).toContainEqual(
                expect.objectContaining({
                    repo: 'alice-awesome-go',
                    status: 'kept',
                    reason: 'it is no longer the repository this Work created (renamed, transferred or replaced)',
                }),
            );
            // The detail names the repository GitHub answered instead — another account's — so
            // it goes to the server log, never to the claimant's response or the stored state.
            expect(warn.mock.calls[0][0]).toContain('someone-else/their-private-repo (id 999)');
            expect(JSON.stringify(result)).not.toContain('their-private-repo');
            expect(JSON.stringify(invitations.setTransferState.mock.calls)).not.toContain(
                'their-private-repo',
            );
        });

        it('keeps the data repository of a Work the platform did not create it for (a linked repository)', async () => {
            workRepo.findById.mockResolvedValue(
                claimWork({
                    owner: 'acme',
                    storageProvider: 'github',
                    websiteRepositoryFullName: null,
                    websiteRepositoryId: null,
                    sourceRepository: {
                        url: 'https://github.com/acme/catalog',
                        owner: 'acme',
                        repo: 'catalog',
                        type: 'link_existing',
                        importedAt: new Date('2026-12-03T00:00:00.000Z'),
                        repositoryId: '333',
                        relatedRepositories: { data: { owner: 'acme', repo: 'catalog' } },
                    },
                }),
            );

            const result = await controller.accept(auth, { token: TOKEN });

            expect(gitFacade.transferRepository).not.toHaveBeenCalled();
            expect(transferred()).not.toContain('acme/awesome-go-data');
            expect(result.repoTransfers).toEqual([
                expect.objectContaining({ owner: 'acme', repo: 'catalog', status: 'kept' }),
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'awesome-go-website',
                    status: 'kept',
                }),
            ]);
        });

        it('with nothing provable, transfers nothing and reports failed — but the claim itself is still accepted', async () => {
            workRepo.findById.mockResolvedValue(
                claimWork({
                    websiteRepositoryFullName: null,
                    websiteRepositoryId: null,
                    sourceRepository: undefined,
                }),
            );

            const result = await controller.accept(auth, { token: TOKEN });

            expect(invitations.tryAccept).toHaveBeenCalledWith('inv-1', 'user-2');
            expect(gitFacade.transferRepository).not.toHaveBeenCalled();
            expect(result.transferStatus).toBe('failed');
            expect(result.repoTransfers?.every((record) => record.status === 'kept')).toBe(true);
            expect(invitations.setTransferState).toHaveBeenCalledWith(
                'inv-1',
                expect.objectContaining({ status: 'failed' }),
            );
        });

        it('a GitHub read that fails keeps that repository and never fails the claim', async () => {
            gitFacade.getRepositoryIdentity.mockRejectedValue(
                Object.assign(new Error('API rate limit exceeded'), { status: 403 }),
            );

            const result = await controller.accept(auth, { token: TOKEN });

            expect(gitFacade.transferRepository).not.toHaveBeenCalled();
            expect(result.transferStatus).toBe('failed');
            expect(result.repoTransfers).toContainEqual(
                expect.objectContaining({
                    status: 'kept',
                    reason: 'it could not be checked right now',
                }),
            );
        });
    });
});
