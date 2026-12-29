import type { Logger } from '@nestjs/common';
import { AccountImportService } from './account-import.service';
import type {
    AccountExportPayload,
    ConflictResolution,
    ExportedWork,
    ImportPreview,
    ImportResult,
} from './types';

interface WorkRow {
    id: string;
    userId: string;
    slug: string;
    name: string;
    owner: string | null;
    importedFromOwner?: string | null;
}

const MARIE = { id: 'user-1', username: 'marie', email: 'marie@example.com' };

/**
 * Marie loads her own export. Her Work "Recipes" was built from an Idea, so neither the Work nor
 * its entry in the file names an owner. What the preview says about it is what the import does.
 */
describe('AccountImportService, an entry finds the Work it was exported from', () => {
    let rows: WorkRow[];

    beforeEach(() => {
        rows = [];
    });

    function seed(row: Partial<WorkRow>): void {
        rows.push({
            id: `work-${rows.length + 1}`,
            userId: MARIE.id,
            slug: 'recipes',
            name: 'Recipes',
            owner: null,
            ...row,
        });
    }

    function makeService(): AccountImportService {
        const ofSlug = (userId: string, slug: string) =>
            rows.filter((row) => row.userId === userId && row.slug === slug);
        const workRepository = {
            findByUser: jest.fn(async (userId: string) =>
                rows.filter((row) => row.userId === userId),
            ),
            findByOwnerAndSlug: jest.fn(
                async (where: { userId: string; owner: string; slug: string }) =>
                    ofSlug(where.userId, where.slug).find((row) => row.owner === where.owner) ??
                    null,
            ),
            findMovedByImport: jest.fn(
                async (where: { userId: string; importedFromOwner: string; slug: string }) =>
                    ofSlug(where.userId, where.slug).filter(
                        (row) => row.importedFromOwner === where.importedFromOwner,
                    ),
            ),
            findAllByUserAndSlug: jest.fn(async (userId: string, slug: string) =>
                ofSlug(userId, slug),
            ),
            existsByUserAndSlug: jest.fn(
                async (userId: string, slug: string) => ofSlug(userId, slug).length > 0,
            ),
            findImportedFromOwner: jest.fn().mockResolvedValue(null),
            create: jest.fn(async (dto: Partial<WorkRow>) => {
                seed(dto);
                return rows[rows.length - 1];
            }),
            update: jest.fn(async (id: string, patch: Partial<WorkRow>) => {
                const stored = rows.find((row) => row.id === id);
                Object.assign(stored ?? {}, patch);
            }),
        };
        const queryRunner = {
            connect: jest.fn(),
            startTransaction: jest.fn(),
            commitTransaction: jest.fn(),
            rollbackTransaction: jest.fn(),
            release: jest.fn(),
        };
        const userRepository = { findById: jest.fn().mockResolvedValue(MARIE), update: jest.fn() };
        const unused = {} as never;
        const service = new AccountImportService(
            { createQueryRunner: () => queryRunner } as never,
            workRepository as never,
            unused,
            unused,
            unused,
            unused,
            unused,
            userRepository as never,
            unused,
            unused,
            unused,
            unused,
        );
        const { logger } = service as unknown as { logger: Logger };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        return service;
    }

    function fileOf(entry: Partial<ExportedWork> = {}): AccountExportPayload {
        const recipes = { name: 'Recipes, new', slug: 'recipes', gitProvider: 'github', ...entry };
        return {
            version: 1,
            includesSecrets: false,
            data: {
                profile: { username: 'marie', email: MARIE.email },
                works: [recipes],
                userPlugins: [],
            },
        } as unknown as AccountExportPayload;
    }

    function preview(file: AccountExportPayload): Promise<ImportPreview> {
        return makeService().previewImport(MARIE.id, file);
    }

    function apply(
        file: AccountExportPayload,
        ...resolutions: ConflictResolution[]
    ): Promise<ImportResult> {
        return makeService().applyImport(MARIE.id, file, resolutions);
    }

    describe('a Work that stores no owner', () => {
        beforeEach(() => seed({}));

        it('is named in the preview and can be overwritten', async () => {
            const { conflicts } = await preview(fileOf());

            expect(conflicts).toEqual([
                { slug: 'recipes', existingName: 'Recipes', incomingName: 'Recipes, new' },
            ]);
        });

        it('is updated by "overwrite", and no second Work appears', async () => {
            const result = await apply(fileOf(), { slug: 'recipes', strategy: 'overwrite' });

            expect(result.errors).toEqual([]);
            expect(result.worksUpdated).toBe(1);
            expect(result.worksCreated).toBe(0);
            expect(rows).toEqual([
                expect.objectContaining({ id: 'work-1', name: 'Recipes, new', owner: null }),
            ]);
        });

        it('stays as it is beside the new slug of "Import with new slug"', async () => {
            const result = await apply(fileOf(), {
                slug: 'recipes',
                strategy: 'rename',
                newSlug: 'recipes-2026',
            });

            expect(result.worksCreated).toBe(1);
            expect(rows.map(({ slug, name }) => ({ slug, name }))).toEqual([
                { slug: 'recipes', name: 'Recipes' },
                { slug: 'recipes-2026', name: 'Recipes, new' },
            ]);
        });

        it('is left alone by "skip", which creates none', async () => {
            const result = await apply(fileOf(), { slug: 'recipes', strategy: 'skip' });

            expect(result.worksSkipped).toBe(1);
            expect(rows).toEqual([expect.objectContaining({ id: 'work-1', name: 'Recipes' })]);
        });
    });

    describe('a Work that only shares the short name', () => {
        const ofTheClub = () => fileOf({ owner: 'garden-club' });

        beforeEach(() => seed({ owner: 'marie' }));

        it('is named in the preview as one the import cannot overwrite', async () => {
            const { conflicts } = await preview(ofTheClub());

            expect(conflicts).toEqual([
                {
                    slug: 'recipes',
                    existingName: 'Recipes',
                    incomingName: 'Recipes, new',
                    notOverwritable: 'other-owner',
                },
            ]);
        });

        it('keeps "skip" from creating a second Work', async () => {
            const result = await apply(ofTheClub(), { slug: 'recipes', strategy: 'skip' });

            expect(result.worksSkipped).toBe(1);
            expect(rows).toHaveLength(1);
        });

        it('lets "Import with new slug" use the new slug', async () => {
            await apply(ofTheClub(), { slug: 'recipes', strategy: 'rename' });

            expect(rows.map((row) => row.slug)).toEqual(['recipes', 'recipes-imported']);
        });

        it('is never overwritten: the entry becomes a Work of its own, as before', async () => {
            const result = await apply(ofTheClub(), { slug: 'recipes', strategy: 'overwrite' });

            expect(result.worksCreated).toBe(1);
            expect(rows).toEqual([
                expect.objectContaining({ name: 'Recipes', owner: 'marie' }),
                expect.objectContaining({ name: 'Recipes, new', owner: 'garden-club' }),
            ]);
        });
    });

    it('says in the preview that several Works of an earlier import cannot be overwritten', async () => {
        seed({ owner: 'marie-new', importedFromOwner: 'marie-old' });
        seed({ owner: 'marie-work', importedFromOwner: 'marie-old' });

        const { conflicts } = await preview(fileOf({ owner: 'marie-old' }));

        expect(conflicts).toEqual([expect.objectContaining({ notOverwritable: 'several-works' })]);
    });

    it("never takes another person's Work of the same short name", async () => {
        seed({ userId: 'user-9' });

        const { conflicts } = await preview(fileOf());
        const result = await apply(fileOf());

        expect(conflicts).toEqual([]);
        expect(result.worksCreated).toBe(1);
        expect(rows[0]).toEqual(expect.objectContaining({ userId: 'user-9', name: 'Recipes' }));
    });
});
