import { ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { ENTITIES } from '../database/_entities-inventory';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';
import { UpdateKbInheritanceDto } from '../dto/kb.dto';
import {
    KbDocumentClass,
    KbDocumentStatus,
    KbReviewState,
    type WorkKbConfig,
} from '../entities/kb-types';
import { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import { KB_COMPANY_PROMPT_MAX_CHARS } from './kb-company-documents';
import { KnowledgeBaseService } from './knowledge-base.service';

const ORG = '00000000-0000-4000-8000-0000000000a1';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000a2';
const SHOP = '00000000-0000-4000-8000-0000000000b1';
const OTHER_WORK = '00000000-0000-4000-8000-0000000000b2';
const PERSONAL_WORK = '00000000-0000-4000-8000-0000000000b3';
const EDITOR = 'marie';
const VIEWER = 'paul';

const ORGANIZATION_OF: Record<string, string | null> = {
    [SHOP]: ORG,
    [OTHER_WORK]: ORG,
    [PERSONAL_WORK]: null,
};

/** What a prompt of a Work carries of its organization's documents, on a real (in-memory) database. */
describe('KnowledgeBaseService: the documents of the organization in a prompt', () => {
    let dataSource: DataSource;
    let documents: Repository<WorkKnowledgeDocument>;
    let kb: KnowledgeBaseService;
    let configs: Record<string, WorkKbConfig | null>;
    const workRow = (id: string) => ({
        id,
        organizationId: ORGANIZATION_OF[id],
        kbConfig: configs[id],
    });
    const workRepository = {
        findById: async (id: string) => workRow(id),
        update: jest.fn(async (id: string, { kbConfig }: { kbConfig: WorkKbConfig }) => {
            configs[id] = kbConfig;
        }),
    };
    const ownershipService = {
        ensureCanView: async (id: string) => ({ work: workRow(id) }),
        ensureCanEdit: async (id: string, userId: string) => {
            if (userId !== EDITOR) throw new ForbiddenException();
            return { work: workRow(id) };
        },
    };
    const retrievalLogRepository = { record: jest.fn(async () => undefined) };

    type Stored = Partial<WorkKnowledgeDocument> & { path: string; text?: string };

    async function store({ text, ...document }: Stored): Promise<string> {
        const fileName = document.path.split('/').pop() ?? '';
        const slug = fileName.replace(/\.md$/, '');
        const saved = await documents.save(
            documents.create({
                slug,
                title: slug,
                kbDocumentClass: document.path.split('/')[0] as KbDocumentClass,
                status: KbDocumentStatus.ACTIVE,
                metadata: { body: text ?? `Text of ${document.path}` },
                ...document,
            }),
        );
        return saved.id;
    }

    async function readBy(workId: string): Promise<string[]> {
        const context = await kb.resolveContext(workId);
        return context.alwaysInjected.map((document) => document.body);
    }

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        // The Works and organizations of these documents are ids only.
        await dataSource.query('PRAGMA foreign_keys = OFF');
        documents = dataSource.getRepository(WorkKnowledgeDocument);
        kb = Object.assign(
            new (KnowledgeBaseService as unknown as new (...a: unknown[]) => KnowledgeBaseService)(
                new WorkKnowledgeDocumentRepository(documents),
            ),
            { workRepository, ownershipService, retrievalLogRepository },
        );
    });

    beforeEach(async () => {
        configs = {};
        workRepository.update.mockClear();
        await documents.clear();
    });

    afterAll(() => dataSource.destroy());

    it('never carries a document of another organization or of another Work', async () => {
        await store({ path: 'legal/terms.md', organizationId: OTHER_ORG, text: 'Their terms' });
        await store({ path: 'style/tone.md', organizationId: OTHER_ORG, text: 'Their tone' });
        await store({ path: 'legal/imprint.md', workId: OTHER_WORK, text: 'Another imprint' });
        await store({ path: 'legal/disclaimer.md', organizationId: ORG, text: 'Our disclaimer' });

        expect(await readBy(SHOP)).toEqual(['Our disclaimer']);
        expect(await readBy(PERSONAL_WORK)).toEqual([]);
    });

    it('carries the legal and style texts of the organization after those of the Work', async () => {
        await store({ path: 'style/tone.md', organizationId: ORG, text: 'Short sentences' });
        await store({ path: 'legal/terms.md', organizationId: ORG, text: 'Company terms' });
        await store({ path: 'seo/words.md', organizationId: ORG, text: 'Company keywords' });
        await store({ path: 'brand/voice.md', workId: SHOP, text: 'Our voice' });

        expect(await readBy(SHOP)).toEqual(['Our voice', 'Company terms', 'Short sentences']);
        expect((await kb.resolveContext(SHOP)).format()).toContain('Company terms');
    });

    it("reads the Work's own version in place of the organization's", async () => {
        await store({ path: 'legal/terms.md', organizationId: ORG, text: 'Company terms' });
        await store({ path: 'legal/terms.md', workId: SHOP, text: 'Terms of the shop' });

        expect(await readBy(SHOP)).toEqual(['Terms of the shop']);
        expect(await readBy(OTHER_WORK)).toEqual(['Company terms']);
    });

    it('leaves out what waits for review, drafts and archived documents', async () => {
        const reviewState = KbReviewState.PROPOSED;
        await store({ path: 'legal/a.md', organizationId: ORG, reviewState });
        await store({ path: 'legal/b.md', organizationId: ORG, status: KbDocumentStatus.DRAFT });
        await store({ path: 'legal/c.md', organizationId: ORG, status: KbDocumentStatus.ARCHIVED });
        await store({ path: 'legal/d.md', organizationId: ORG, text: 'Company terms' });
        await store({ path: 'legal/d.md', workId: SHOP, reviewState, text: 'Not accepted yet' });

        expect(await readBy(SHOP)).toEqual(['Company terms']);
    });

    describe('after a consolidation', () => {
        const replacedBy = (supersededById: string) =>
            ({ state: 'superseded', supersededById, reason: 'near-duplicate', runAt: '' }) as const;

        it('reads the replacement only', async () => {
            const current = await store({ path: 'legal/new.md', organizationId: ORG, text: 'New' });
            const consolidation = replacedBy(current);
            await store({ path: 'legal/old.md', organizationId: ORG, consolidation, text: 'Old' });

            expect(await readBy(SHOP)).toEqual(['New']);
        });

        it('does not bring the old text back when the Work has its own version of the new one', async () => {
            const current = await store({ path: 'legal/new.md', organizationId: ORG, text: 'New' });
            const consolidation = replacedBy(current);
            await store({ path: 'legal/old.md', organizationId: ORG, consolidation, text: 'Old' });
            await store({ path: 'legal/new.md', workId: SHOP, text: 'New for the shop' });

            expect(await readBy(SHOP)).toEqual(['New for the shop']);
        });

        it('keeps a text whose replacement belongs to another Work', async () => {
            const elsewhere = await store({ path: 'legal/terms.md', workId: OTHER_WORK });
            await store({
                path: 'legal/terms.md',
                organizationId: ORG,
                consolidation: replacedBy(elsewhere),
                text: 'Company terms',
            });

            expect(await readBy(SHOP)).toEqual(['Company terms']);
        });

        it("reads the organization's text again when it replaced the Work's version", async () => {
            const company = await store({
                path: 'legal/terms.md',
                organizationId: ORG,
                text: 'Company terms',
            });
            const consolidation = replacedBy(company);
            await store({ path: 'legal/terms.md', workId: SHOP, consolidation, text: 'Old copy' });

            expect(await readBy(SHOP)).toEqual(['Company terms']);
        });
    });

    it('leaves a question open when only company documents were there to answer it', async () => {
        await store({ path: 'legal/terms.md', organizationId: ORG, text: 'Company terms' });
        jest.spyOn(kb, 'semanticSearch').mockResolvedValue([]);
        const query = 'How do we ship to Norway?';
        retrievalLogRepository.record.mockClear();
        await kb.resolveContext(SHOP, { query });
        await new Promise(setImmediate);

        expect(retrievalLogRepository.record).toHaveBeenCalledWith(
            expect.objectContaining({ queryText: query, resultCount: 0, documentIds: [] }),
        );
    });

    it('cuts one long company text and keeps the short ones whole', async () => {
        const long = 'x'.repeat(20_000);
        await store({ path: 'legal/a-policy.md', organizationId: ORG, text: long });
        await store({ path: 'legal/disclaimer.md', organizationId: ORG, text: 'Our disclaimer' });

        const [policy, disclaimer] = await readBy(SHOP);
        expect(disclaimer).toBe('Our disclaimer');
        expect(policy).toMatch(/^x+\n\[…truncated\]$/);
        expect(policy.length).toBeLessThan(KB_COMPANY_PROMPT_MAX_CHARS + 20);
    });

    describe('when a Work decides', () => {
        const setLegal = (legal: 'inherit' | 'override' | 'disabled') =>
            kb.updateInheritanceSettings(SHOP, EDITOR, { legal });

        async function listed(): Promise<string[]> {
            const rows = await kb.resolveInheritableDocuments(SHOP, ORG);
            return rows.map((document) => document.title).sort();
        }

        beforeEach(async () => {
            await store({ path: 'legal/company.md', organizationId: ORG, text: 'Company terms' });
            await store({ path: 'style/tone.md', organizationId: ORG, text: 'Short sentences' });
            await store({ path: 'legal/shop.md', workId: SHOP, text: 'French terms' });
        });

        it('uses the documents of the organization until somebody says otherwise', async () => {
            const everything = ['French terms', 'Company terms', 'Short sentences'];
            expect(await readBy(SHOP)).toEqual(everything);
            expect(await listed()).toEqual(['company', 'shop', 'tone']);

            configs[SHOP] = { inheritance: { legal: 'sometimes' as never } };
            expect(await readBy(SHOP)).toEqual(everything);
        });

        it('reads only its own documents of a class with `override`', async () => {
            await setLegal('override');
            expect(await readBy(SHOP)).toEqual(['French terms', 'Short sentences']);
            expect(await listed()).toEqual(['shop', 'tone']);
            expect(await readBy(OTHER_WORK)).toEqual(['Company terms', 'Short sentences']);
        });

        it('reads no document of a class with `disabled`, and all of them again later', async () => {
            await setLegal('disabled');
            expect(await readBy(SHOP)).toEqual(['Short sentences']);
            expect(await listed()).toEqual(['tone']);

            await setLegal('inherit');
            expect(await readBy(SHOP)).toHaveLength(3);
        });

        it('keeps the rest of the stored object and the other classes', async () => {
            const retrievalConfig = { maxContextDocs: 5 };
            configs[SHOP] = { retrievalConfig, inheritance: { seo: 'disabled' } };
            const answer = await setLegal('override');

            const modes = { legal: 'override', style: 'inherit', seo: 'disabled' };
            expect(configs[SHOP]).toEqual({ retrievalConfig, inheritance: modes });
            const companyDocuments = { legal: 1, style: 1, seo: 0 };
            expect(answer).toEqual({ modes, companyDocuments });
            expect(await kb.getInheritanceSettings(SHOP, VIEWER)).toEqual(answer);
        });

        it('is changed only by people who may edit the Work', async () => {
            const change = kb.updateInheritanceSettings(SHOP, VIEWER, { legal: 'disabled' });
            await expect(change).rejects.toBeInstanceOf(ForbiddenException);
            expect(workRepository.update).not.toHaveBeenCalled();
        });

        it('has nothing to decide without an organization', async () => {
            configs[PERSONAL_WORK] = { inheritance: { legal: 'disabled' } };
            await store({ path: 'legal/mine.md', workId: PERSONAL_WORK, text: 'My terms' });
            expect(await readBy(PERSONAL_WORK)).toEqual(['My terms']);

            const settings = await kb.getInheritanceSettings(PERSONAL_WORK, VIEWER);
            expect(settings.companyDocuments).toBeNull();
            const change = kb.updateInheritanceSettings(PERSONAL_WORK, EDITOR, {
                legal: 'inherit',
            });
            await expect(change).rejects.toMatchObject({ status: 409 });
        });

        it('takes the three modes and nothing else', async () => {
            const errorsOf = async (body: object) => {
                const dto = plainToInstance(UpdateKbInheritanceDto, body);
                return (await validate(dto)).map((error) => error.property);
            };
            const valid = { legal: 'inherit', style: 'override', seo: 'disabled' };
            expect(await errorsOf(valid)).toEqual([]);
            expect(await errorsOf({})).toEqual([]);
            expect(await errorsOf({ legal: 'off', style: null, seo: true })).toEqual([
                'legal',
                'style',
                'seo',
            ]);
        });
    });
});
