import {
    BadRequestException,
    ConflictException,
    InternalServerErrorException,
    NotFoundException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { SkillsService } from '../skills.service';
import { ActivityActionType } from '../../entities/activity-log.types';

function makeSkill(over: any = {}) {
    return {
        id: 'sk1',
        userId: 'u1',
        ownerType: 'tenant',
        ownerId: 'u1',
        slug: 'one',
        title: 'One',
        description: 'desc',
        frontmatter: { name: 'one', description: 'desc' },
        instructionsMd: '# Hello',
        contentHash: 'abc',
        version: '1.0.0',
        sourceCatalogSlug: null,
        sourceCatalogVersion: null,
        sourcePath: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
    };
}

describe('SkillsService', () => {
    let skills: any;
    let bindings: any;
    let activity: any;
    let svc: SkillsService;

    beforeEach(() => {
        skills = {
            findById: jest.fn(),
            findByIdAndUser: jest.fn(),
            findByOwnerSlug: jest.fn(),
            findTitlesOfOwner: jest.fn(async () => []),
            findByUserIdFiltered: jest.fn(),
            create: jest.fn(),
            updateById: jest.fn(),
            updateByIdAndUser: jest.fn(),
            deleteById: jest.fn(),
            deleteByIdAndUser: jest.fn(),
        };
        bindings = {
            findBySkillId: jest.fn().mockResolvedValue([]),
            findByIdAndUser: jest.fn(),
            findByTargetAndUser: jest.fn().mockResolvedValue([]),
            create: jest.fn(),
            updateByIdAndUser: jest.fn(),
            deleteById: jest.fn(),
            deleteByIdAndUser: jest.fn(),
            resolveActive: jest.fn().mockResolvedValue([]),
        };
        activity = { log: jest.fn().mockResolvedValue(undefined) };
        svc = new SkillsService(skills, bindings, activity);
    });

    describe('create', () => {
        it('rejects empty title (no slugifiable text)', async () => {
            await expect(
                svc.create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    title: '   ',
                    description: 'd',
                    instructionsMd: 'x',
                }),
            ).rejects.toThrow(BadRequestException);
        });

        it('rejects secret-bearing body', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(null);
            await expect(
                svc.create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    title: 'X',
                    description: 'd',
                    instructionsMd: 'GH=ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
                }),
            ).rejects.toThrow(/Secret-like/);
        });

        it('rejects 64KB+ body', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(null);
            const huge = 'a'.repeat(64 * 1024 + 1);
            await expect(
                svc.create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    title: 'X',
                    description: 'd',
                    instructionsMd: huge,
                }),
            ).rejects.toThrow(/max 64 KB/);
        });

        it('rejects on slug conflict in same scope', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(makeSkill());
            await expect(
                svc.create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    title: 'One',
                    description: 'd',
                    instructionsMd: 'x',
                }),
            ).rejects.toThrow(ConflictException);
        });

        it('answers a title that is taken with a code', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(makeSkill());

            const refused = await svc
                .create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    title: 'One',
                    description: 'd',
                    instructionsMd: 'x',
                })
                .catch((e) => e);

            expect(refused.getStatus()).toBe(409);
            expect(refused.getResponse()).toMatchObject({ code: 'skill_slug_taken' });
        });

        it('takes another title that gives the same slug, and still refuses one it was sent', async () => {
            const holder = makeSkill({ title: 'Отчёт 2026', slug: '-2026' });
            skills.findByOwnerSlug.mockImplementation(async (_type, _owner, slug) =>
                slug === '-2026' ? holder : null,
            );
            const input = {
                ownerType: 'tenant' as const,
                ownerId: 'u1',
                title: 'План 2026',
                description: 'd',
                instructionsMd: 'x',
            };

            await svc.create('u1', input);

            const [created] = skills.create.mock.calls[0];
            expect(created.slug).toMatch(/^skill-[0-9a-f]{10}$/);
            await expect(svc.create('u1', { ...input, slug: '-2026' })).rejects.toThrow(
                ConflictException,
            );
        });

        it('rejects tenant scope for another user id', async () => {
            await expect(
                svc.create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u2',
                    title: 'X',
                    description: 'd',
                    instructionsMd: 'x',
                }),
            ).rejects.toThrow(NotFoundException);
            expect(skills.findByOwnerSlug).not.toHaveBeenCalled();
        });

        it('fails closed when a non-tenant ownership repository is unavailable', async () => {
            await expect(
                svc.create('u1', {
                    ownerType: 'agent',
                    ownerId: 'agent-1',
                    title: 'X',
                    description: 'd',
                    instructionsMd: 'x',
                }),
            ).rejects.toThrow(InternalServerErrorException);
            expect(skills.findByOwnerSlug).not.toHaveBeenCalled();
        });

        it('happy path persists + sets contentHash', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(null);
            skills.create.mockImplementationOnce((d: any) => Promise.resolve({ id: 'new', ...d }));
            const out = await svc.create('u1', {
                ownerType: 'tenant',
                ownerId: 'u1',
                title: 'New',
                description: 'd',
                instructionsMd: '# Body',
            });
            expect(out.id).toBe('new');
            expect(skills.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    slug: 'new',
                    title: 'New',
                    contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
                    frontmatter: expect.objectContaining({ name: 'new' }),
                }),
            );
        });
    });

    describe('isAccountSlugTaken', () => {
        it('is true when the account has a Skill with the slug asked for', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce({ id: 's1', slug: 'harbor-notes' });
            await expect(
                svc.isAccountSlugTaken('u1', { slug: 'harbor-notes', title: 'Anything' }),
            ).resolves.toBe(true);
            expect(skills.findByOwnerSlug).toHaveBeenCalledWith('tenant', 'u1', 'harbor-notes');
        });

        it('reads the slug from the title when none is given', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(null);
            await expect(svc.isAccountSlugTaken('u1', { title: 'Harbor Notes' })).resolves.toBe(
                false,
            );
            expect(skills.findByOwnerSlug).toHaveBeenCalledWith('tenant', 'u1', 'harbor-notes');
        });

        it('is false without a lookup when the title gives no slug', async () => {
            await expect(svc.isAccountSlugTaken('u1', { title: '   ' })).resolves.toBe(false);
            expect(skills.findByOwnerSlug).not.toHaveBeenCalled();
        });

        it('agrees with create', async () => {
            skills.findByOwnerSlug.mockResolvedValue({
                id: 's1',
                slug: 'harbor-notes',
                title: 'Harbor Notes',
            });
            await expect(svc.isAccountSlugTaken('u1', { title: 'Harbor Notes' })).resolves.toBe(
                true,
            );
            await expect(
                svc.create('u1', {
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    title: 'Harbor Notes',
                    description: 'd',
                    instructionsMd: 'x',
                }),
            ).rejects.toThrow(ConflictException);
        });
    });

    describe('accountSlugOf', () => {
        it('gives the slug asked for, else the one the title gives', () => {
            expect(svc.accountSlugOf({ slug: 'harbor-notes', title: 'Anything' })).toBe(
                'harbor-notes',
            );
            expect(svc.accountSlugOf({ title: 'Release Notes' })).toBe('release-notes');
        });

        it('gives two titles in another alphabet two slugs', () => {
            const first = svc.accountSlugOf({ title: 'Новые заметки' });
            const second = svc.accountSlugOf({ title: 'Старые заметки' });

            expect(first).toMatch(/^skill-[0-9a-f]{10}$/);
            expect(second).toMatch(/^skill-[0-9a-f]{10}$/);
            expect(first).not.toBe(second);
            expect(svc.accountSlugOf({ title: 'メモ' })).toMatch(/^skill-[0-9a-f]{10}$/);
        });
    });

    describe('update', () => {
        it('404s for cross-user', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(null);
            await expect(svc.update('u1', 'sk1', { title: 'New' })).rejects.toThrow(
                NotFoundException,
            );
        });

        it('recomputes contentHash when instructionsMd changes', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill({ instructionsMd: '# New' }));
            await svc.update('u1', 'sk1', { instructionsMd: '# New' });
            expect(skills.updateByIdAndUser).toHaveBeenCalledWith(
                'sk1',
                'u1',
                expect.objectContaining({
                    instructionsMd: '# New',
                    contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
                }),
            );
        });

        it('uses ownership-scoped delete', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            await svc.remove('u1', 'sk1');
            expect(skills.deleteByIdAndUser).toHaveBeenCalledWith('sk1', 'u1');
            expect(skills.deleteById).not.toHaveBeenCalled();
        });
    });

    describe('installFromCatalog', () => {
        it('rejects when slug already installed in target scope', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(makeSkill());
            await expect(
                svc.installFromCatalog('u1', {
                    catalogProviderId: 'everworks-skills',
                    catalogSlug: 'one',
                    ownerType: 'tenant',
                    ownerId: 'u1',
                    entry: {
                        slug: 'one',
                        title: 'One',
                        description: 'd',
                        frontmatter: { name: 'one', description: 'd' },
                        body: '# x',
                        version: '1.0.0',
                    },
                }),
            ).rejects.toThrow(ConflictException);
        });

        it('happy path emits SKILL_INSTALLED activity', async () => {
            skills.findByOwnerSlug.mockResolvedValueOnce(null);
            skills.create.mockResolvedValueOnce(makeSkill({ id: 'new' }));
            await svc.installFromCatalog('u1', {
                catalogProviderId: 'p',
                catalogSlug: 'one',
                ownerType: 'tenant',
                ownerId: 'u1',
                entry: {
                    slug: 'one',
                    title: 'One',
                    description: 'd',
                    frontmatter: { name: 'one', description: 'd' },
                    body: '# x',
                    version: '1.0.0',
                },
            });
            expect(activity.log).toHaveBeenCalledWith(
                expect.objectContaining({ actionType: ActivityActionType.SKILL_INSTALLED }),
            );
        });
    });

    describe('updateFromCatalog', () => {
        const entry = {
            slug: 'one',
            title: 'One, better',
            description: 'd2',
            frontmatter: { name: 'one', description: 'd2' },
            body: '# better',
            version: '1.1.0',
        };

        it('replaces what the catalog wrote and keeps everything else', async () => {
            skills.findByIdAndUser.mockResolvedValue(makeSkill());

            await svc.updateFromCatalog('u1', 'sk1', { entry });

            expect(skills.updateByIdAndUser).toHaveBeenCalledWith('sk1', 'u1', {
                title: 'One, better',
                description: 'd2',
                frontmatter: { name: 'one', description: 'd2' },
                instructionsMd: '# better',
                contentHash: expect.any(String),
                version: '1.1.0',
                sourceCatalogVersion: '1.1.0',
                sourceContentHash: expect.any(String),
            });
            expect(bindings.deleteByIdAndUser).not.toHaveBeenCalled();
        });

        it('writes the update into the activity with the name and the version', async () => {
            skills.findByIdAndUser.mockResolvedValue(makeSkill({ title: 'One, better' }));

            await svc.updateFromCatalog('u1', 'sk1', { entry });

            expect(activity.log).toHaveBeenCalledTimes(1);
            expect(activity.log).toHaveBeenCalledWith(
                expect.objectContaining({
                    actionType: ActivityActionType.SKILL_UPDATED,
                    details: {
                        skillName: 'One, better',
                        version: '1.1.0',
                        resourceType: 'skill',
                        resourceId: 'sk1',
                    },
                }),
            );
        });

        it('keeps a text that was edited after the person confirmed', async () => {
            skills.findByIdAndUser.mockResolvedValue(makeSkill({ contentHash: 'b'.repeat(64) }));

            await expect(
                svc.updateFromCatalog('u1', 'sk1', { entry, seenContentHash: 'a'.repeat(64) }),
            ).rejects.toThrow(ConflictException);
            expect(skills.updateByIdAndUser).not.toHaveBeenCalled();
        });
    });

    describe('createBinding', () => {
        it('requires targetId for non-tenant types', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            await expect(
                svc.createBinding('u1', { skillId: 'sk1', targetType: 'agent' }),
            ).rejects.toThrow(BadRequestException);
        });

        it('allows targetId=null only for tenant scope', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            bindings.create.mockResolvedValueOnce({
                id: 'b1',
                skillId: 'sk1',
                targetType: 'tenant',
            });
            const out = await svc.createBinding('u1', { skillId: 'sk1', targetType: 'tenant' });
            expect(out.id).toBe('b1');
            expect(bindings.create).toHaveBeenCalledWith(
                expect.objectContaining({ targetType: 'tenant', targetId: null }),
            );
            expect(activity.log).toHaveBeenCalledWith(
                expect.objectContaining({ actionType: ActivityActionType.SKILL_ATTACHED_TO_AGENT }),
            );
        });

        it('refuses to attach a Skill to the whole account a second time', async () => {
            const row = { id: 'b1', skillId: 'sk1', targetType: 'tenant', targetId: null };
            const attach = () => svc.createBinding('u1', { skillId: 'sk1', targetType: 'tenant' });
            skills.findByIdAndUser.mockResolvedValue(makeSkill());
            bindings.create.mockResolvedValue(row);
            bindings.findBySkillId.mockResolvedValueOnce([]).mockResolvedValue([row]);

            await attach();
            const refusal = await attach().catch((error: unknown) => error);

            expect(refusal).toBeInstanceOf(ConflictException);
            expect((refusal as ConflictException).getResponse()).toMatchObject({
                code: 'skill_already_attached',
            });
            expect(bindings.create).toHaveBeenCalledTimes(1);
        });

        it('attaches a Skill of the whole account to a Work as well', async () => {
            const works = { findById: jest.fn().mockResolvedValue({ id: 'w1', userId: 'u1' }) };
            const service = new SkillsService(
                skills,
                bindings,
                activity,
                undefined,
                undefined,
                works as any,
            );
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            bindings.findBySkillId.mockResolvedValueOnce([
                { id: 'b1', targetType: 'tenant', targetId: null },
            ]);
            bindings.create.mockResolvedValueOnce({ id: 'b2' });

            const input = { skillId: 'sk1', targetType: 'work', targetId: 'w1' } as const;
            await expect(service.createBinding('u1', input)).resolves.toEqual({ id: 'b2' });
        });

        it('gives the same refusal to the second of two clicks at once', async () => {
            const lostRace = new QueryFailedError(
                'INSERT',
                [],
                Object.assign(new Error('duplicate key value'), { code: '23505' }),
            );
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            bindings.create.mockRejectedValueOnce(lostRace);

            await expect(
                svc.createBinding('u1', { skillId: 'sk1', targetType: 'tenant' }),
            ).rejects.toMatchObject({ response: { code: 'skill_already_attached' } });
        });

        it('rejects binding to another tenant id', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            await expect(
                svc.createBinding('u1', {
                    skillId: 'sk1',
                    targetType: 'tenant',
                    targetId: 'u2',
                }),
            ).rejects.toThrow(NotFoundException);
            expect(bindings.create).not.toHaveBeenCalled();
        });
    });

    describe('listBindings', () => {
        it('forwards userId so the repository scopes the lookup (IDOR defense)', async () => {
            skills.findByIdAndUser.mockResolvedValueOnce(makeSkill());
            await svc.listBindings('u1', 'sk1');
            expect(bindings.findBySkillId).toHaveBeenCalledWith('sk1', 'u1');
        });
    });

    describe('listTargetBindings', () => {
        const withWork = (work: { id: string; userId: string } | null) =>
            new SkillsService(skills, bindings, activity, undefined, undefined, {
                findById: jest.fn().mockResolvedValue(work),
            } as any);

        it('lists what the person attached to their Work and what reaches it from the account', async () => {
            const onWork = { id: 'b1', targetType: 'work', targetId: 'w1' };
            const onAccount = { id: 'b2', targetType: 'tenant', targetId: null };
            bindings.findByTargetAndUser.mockImplementation(async (_user: string, type: string) =>
                type === 'work' ? [onWork] : [onAccount],
            );

            const found = await withWork({ id: 'w1', userId: 'u1' }).listTargetBindings(
                'u1',
                'work',
                'w1',
            );

            expect(found).toEqual({ attached: [onWork], inherited: [onAccount] });
            expect(bindings.findByTargetAndUser).toHaveBeenCalledWith('u1', 'work', 'w1');
            expect(bindings.findByTargetAndUser).toHaveBeenCalledWith('u1', 'tenant', null);
        });

        it("404s for somebody else's Work and reads nothing", async () => {
            const service = withWork({ id: 'w1', userId: 'someone-else' });

            await expect(service.listTargetBindings('u1', 'work', 'w1')).rejects.toThrow(
                NotFoundException,
            );
            expect(bindings.findByTargetAndUser).not.toHaveBeenCalled();
        });
    });

    describe('updateBinding', () => {
        it('changes only what was sent, on a binding of the caller', async () => {
            bindings.findByIdAndUser.mockResolvedValueOnce({
                id: 'b1',
                skillId: 'sk1',
                injectIntoAgent: true,
                injectIntoGenerator: false,
            });

            const changed = await svc.updateBinding('u1', 'b1', {
                priority: undefined,
                injectIntoGenerator: true,
            });

            expect(bindings.updateByIdAndUser).toHaveBeenCalledWith('b1', 'u1', {
                injectIntoGenerator: true,
            });
            expect(changed).toMatchObject({ injectIntoAgent: true, injectIntoGenerator: true });
        });

        it('404s for a binding of another user', async () => {
            bindings.findByIdAndUser.mockResolvedValueOnce(null);

            await expect(svc.updateBinding('u1', 'b1', { priority: 5 })).rejects.toThrow(
                NotFoundException,
            );
            expect(bindings.updateByIdAndUser).not.toHaveBeenCalled();
        });
    });

    describe('removeBinding', () => {
        it('404s for cross-user', async () => {
            bindings.findByIdAndUser.mockResolvedValueOnce(null);
            await expect(svc.removeBinding('u1', 'b1')).rejects.toThrow(NotFoundException);
            expect(bindings.deleteByIdAndUser).not.toHaveBeenCalled();
            expect(bindings.deleteById).not.toHaveBeenCalled();
        });

        it('uses ownership-scoped delete (IDOR defense)', async () => {
            bindings.findByIdAndUser.mockResolvedValueOnce({ id: 'b1', userId: 'u1' });
            const out = await svc.removeBinding('u1', 'b1');
            expect(out).toEqual({ deleted: true });
            expect(bindings.deleteByIdAndUser).toHaveBeenCalledWith('b1', 'u1');
            expect(bindings.deleteById).not.toHaveBeenCalled();
        });
    });
});
