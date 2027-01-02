// Mock the agent barrels the controller imports so this unit spec
// doesn't pull in the full TypeORM / service graph. We inject mock
// collaborators directly via the constructor, so the barrels only need
// to exist as empty modules. Mirrors `members.controller.spec.ts`.
jest.mock('@ever-works/agent/services', () => ({}));
jest.mock('@ever-works/agent/dto', () => ({}));
jest.mock('@ever-works/agent/entities', () => ({}));
jest.mock('../organizations/organization-membership.service', () => ({
    OrganizationMembershipService: class {},
}));
jest.mock('../auth', () => ({
    AuthSessionGuard: class {},
    CurrentUser: () => () => undefined,
}));

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { OrgKbController } from './org-kb.controller';
import type { OrganizationMembershipService } from '../organizations/organization-membership.service';
import type { KnowledgeBaseService, WorkOwnershipService } from '@ever-works/agent/services';
import type { AuthenticatedUser } from '@src/auth/types/auth.types';

describe('OrgKbController', () => {
    let kb: {
        listOrgDocuments: jest.Mock;
        createOrgDocument: jest.Mock;
        getOrgDocument: jest.Mock;
        editOrgDocument: jest.Mock;
        deleteOrgDocument: jest.Mock;
        resolveInheritableDocuments: jest.Mock;
        searchInheritableDocuments: jest.Mock;
        getInheritedDocument: jest.Mock;
        updateInheritanceSettings: jest.Mock;
    };
    let membership: { ensureMember: jest.Mock; ensureAdmin: jest.Mock };
    let ownership: { ensureCanView: jest.Mock };
    let controller: OrgKbController;
    const auth = { userId: 'u-1', authMethod: 'session' } as AuthenticatedUser;

    beforeEach(() => {
        kb = {
            listOrgDocuments: jest.fn().mockResolvedValue([{ id: 'd1' }]),
            createOrgDocument: jest.fn().mockResolvedValue({ id: 'd-new' }),
            getOrgDocument: jest.fn().mockResolvedValue({ id: 'd1' }),
            editOrgDocument: jest.fn().mockResolvedValue({ id: 'd1' }),
            deleteOrgDocument: jest.fn().mockResolvedValue(true),
            resolveInheritableDocuments: jest.fn().mockResolvedValue([]),
            searchInheritableDocuments: jest.fn().mockResolvedValue([{ id: 'd1' }]),
            getInheritedDocument: jest.fn().mockResolvedValue({ body: 'x' }),
            updateInheritanceSettings: jest.fn().mockResolvedValue({ companyDocuments: null }),
        };
        membership = {
            ensureMember: jest.fn().mockResolvedValue({ id: 'o-1', tenantId: 't-1' }),
            ensureAdmin: jest.fn().mockResolvedValue({ id: 'o-1', tenantId: 't-1' }),
        };
        ownership = {
            ensureCanView: jest.fn().mockResolvedValue({ work: { organizationId: 'o-1' } }),
        };
        controller = new OrgKbController(
            kb as unknown as KnowledgeBaseService,
            membership as unknown as OrganizationMembershipService,
            ownership as unknown as WorkOwnershipService,
        );
    });

    afterEach(() => jest.restoreAllMocks());

    it('lets a person choose the company documents of a Work, not a run of it', async () => {
        const choice = { legal: 'override' as const };
        await controller.updateInheritance(auth, 'w-1', choice);
        expect(kb.updateInheritanceSettings).toHaveBeenCalledWith('w-1', 'u-1', choice);

        kb.updateInheritanceSettings.mockClear();
        const run = { fleetRunCredential: { jobId: 'job-1' } } as never;
        const change = controller.updateInheritance(auth, 'w-1', choice, run);
        await expect(change).rejects.toBeInstanceOf(ForbiddenException);
        expect(kb.updateInheritanceSettings).not.toHaveBeenCalled();
    });

    describe('one document of the Organization', () => {
        const notMine = new NotFoundException('Organization o-1 not found');

        it('is read by a member, by its id or by its path', async () => {
            await controller.getOrgDocument(auth, 'o-1', ['legal', 'terms.md']);
            expect(membership.ensureMember).toHaveBeenCalledWith('o-1', 'u-1');
            expect(kb.getOrgDocument).toHaveBeenCalledWith('o-1', 'legal/terms.md');
        });

        it('is edited by an admin only', async () => {
            membership.ensureAdmin.mockRejectedValue(new ForbiddenException());
            await expect(
                controller.updateOrgDocument(auth, 'o-1', 'd1', { title: 'T' }),
            ).rejects.toBeInstanceOf(ForbiddenException);
            await expect(controller.deleteOrgDocument(auth, 'o-1', 'd1')).rejects.toBeInstanceOf(
                ForbiddenException,
            );
            expect(kb.editOrgDocument).not.toHaveBeenCalled();
            expect(kb.deleteOrgDocument).not.toHaveBeenCalled();
        });

        it('hands the edit over with the fingerprint it was made on', async () => {
            const hash = 'a'.repeat(64);
            await controller.updateOrgDocument(
                auth,
                'o-1',
                'd1',
                { body: 'New address', status: 'archived' as never },
                undefined,
                hash,
            );
            const [orgId, docId, userId, patch, options] = kb.editOrgDocument.mock.calls[0];
            expect([orgId, docId, userId]).toEqual(['o-1', 'd1', 'u-1']);
            expect(patch).toMatchObject({ body: 'New address', status: 'archived' });
            expect(patch).not.toHaveProperty('reviewState');
            expect(options).toEqual({ baseContentHash: hash });
        });

        it('refuses a fingerprint that is none before anything is written', async () => {
            const edit = controller.updateOrgDocument(
                auth,
                'o-1',
                'd1',
                { body: 'New address' },
                undefined,
                'not-a-fingerprint',
            );
            await expect(edit).rejects.toMatchObject({
                status: 400,
                response: { code: 'KbBaseContentHashInvalid' },
            });
            expect(kb.editOrgDocument).not.toHaveBeenCalled();
        });

        it("puts an edit that is not a person's session back to review", async () => {
            const key = { userId: 'u-1', authMethod: 'api-key' } as unknown as AuthenticatedUser;
            await controller.updateOrgDocument(key, 'o-1', 'd1', { body: 'New address' });
            expect(kb.editOrgDocument.mock.calls[0][3]).toMatchObject({ reviewState: 'proposed' });
        });

        it('answers 404 when another organization has it, or nobody', async () => {
            kb.getOrgDocument.mockResolvedValue(null);
            kb.editOrgDocument.mockResolvedValue(null);
            kb.deleteOrgDocument.mockResolvedValue(false);
            const answers = [
                controller.getOrgDocument(auth, 'o-1', 'd1'),
                controller.updateOrgDocument(auth, 'o-1', 'd1', { title: 'T' }),
                controller.deleteOrgDocument(auth, 'o-1', 'd1'),
            ];
            for (const answer of answers) {
                await expect(answer).rejects.toMatchObject({
                    message: 'KB document not found: d1',
                    status: 404,
                });
            }
        });

        it('is not touched for an organization of another account', async () => {
            membership.ensureMember.mockRejectedValue(notMine);
            membership.ensureAdmin.mockRejectedValue(notMine);
            await expect(controller.getOrgDocument(auth, 'o-1', 'd1')).rejects.toBe(notMine);
            await expect(controller.deleteOrgDocument(auth, 'o-1', 'd1')).rejects.toBe(notMine);
            expect(kb.getOrgDocument).not.toHaveBeenCalled();
            expect(kb.deleteOrgDocument).not.toHaveBeenCalled();
        });
    });

    describe('listOrgDocuments', () => {
        it('gates on ensureMember before listing', async () => {
            const result = await controller.listOrgDocuments(auth, 'o-1', {} as never);

            expect(membership.ensureMember).toHaveBeenCalledWith('o-1', 'u-1');
            expect(kb.listOrgDocuments).toHaveBeenCalledWith('o-1', { class: undefined });
            expect(result).toEqual([{ id: 'd1' }]);
        });

        it('does NOT list when the membership guard rejects (cross-tenant blocked)', async () => {
            membership.ensureMember.mockRejectedValue(
                new NotFoundException('Organization o-1 not found'),
            );
            await expect(
                controller.listOrgDocuments(auth, 'o-1', {} as never),
            ).rejects.toBeInstanceOf(NotFoundException);
            expect(kb.listOrgDocuments).not.toHaveBeenCalled();
        });
    });

    describe('createOrgDocument', () => {
        const body = {
            path: 'legal/privacy.md',
            title: 'Privacy',
            class: 'legal',
            body: 'text',
        } as never;

        it('gates on ensureAdmin before creating', async () => {
            const result = await controller.createOrgDocument(auth, 'o-1', body);

            expect(membership.ensureAdmin).toHaveBeenCalledWith('o-1', 'u-1');
            expect(kb.createOrgDocument).toHaveBeenCalledWith('o-1', 'u-1', expect.any(Object));
            expect(result).toEqual({ id: 'd-new' });
        });

        it('does NOT create when the admin guard rejects (cross-tenant write blocked)', async () => {
            membership.ensureAdmin.mockRejectedValue(
                new NotFoundException('Organization o-1 not found'),
            );
            await expect(controller.createOrgDocument(auth, 'o-1', body)).rejects.toBeInstanceOf(
                NotFoundException,
            );
            expect(kb.createOrgDocument).not.toHaveBeenCalled();
        });
    });

    describe('resolveInheritable', () => {
        it('derives the org scope from the Work, ignoring a matching supplied orgId', async () => {
            await controller.resolveInheritable(auth, 'w-1', 'o-1');
            expect(ownership.ensureCanView).toHaveBeenCalledWith('w-1', 'u-1');
            expect(kb.resolveInheritableDocuments).toHaveBeenCalledWith('w-1', 'o-1');
        });

        it('rejects a supplied orgId that does not match the Work org', async () => {
            await expect(
                controller.resolveInheritable(auth, 'w-1', 'o-FOREIGN'),
            ).rejects.toBeInstanceOf(ForbiddenException);
            expect(kb.resolveInheritableDocuments).not.toHaveBeenCalled();
        });

        it('searches them in the org scope of the Work', async () => {
            await controller.resolveInheritable(auth, 'w-1', '', ' refund ', 'true');
            expect(ownership.ensureCanView).toHaveBeenCalledWith('w-1', 'u-1');
            expect(kb.searchInheritableDocuments).toHaveBeenCalledWith('w-1', 'o-1', {
                q: 'refund',
                searchBody: true,
            });
            expect(kb.resolveInheritableDocuments).not.toHaveBeenCalled();
        });

        it('refuses a search longer than that of a Work document', async () => {
            await expect(
                controller.resolveInheritable(auth, 'w-1', 'o-1', 'a'.repeat(201)),
            ).rejects.toBeInstanceOf(BadRequestException);
        });
    });
});
