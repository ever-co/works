import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/_entities-inventory';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';
import { KbDocumentClass, KbDocumentStatus } from '../entities/kb-types';
import { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import { KnowledgeBaseService } from './knowledge-base.service';

const WORK = '00000000-0000-4000-8000-0000000000b1';
const ORG = '00000000-0000-4000-8000-0000000000a1';
const PAVEL = 'user-1';

/** Pavel's tool asks for `brand/voice`. The app stored it as `brand/voice.md`. */
describe('KnowledgeBaseService: a path without its ending', () => {
    let dataSource: DataSource;
    let kb: KnowledgeBaseService;
    let ensureCanView: jest.Mock;

    const seed = (path: string, fields: Partial<WorkKnowledgeDocument> = {}) => {
        const documents = dataSource.getRepository(WorkKnowledgeDocument);
        return documents.save(
            documents.create({
                workId: WORK,
                path,
                slug: path.replace(/\W+/g, '-'),
                title: path,
                kbDocumentClass: KbDocumentClass.STYLE,
                status: KbDocumentStatus.ACTIVE,
                metadata: { body: `Text of ${path}` },
                ...fields,
            } as Partial<WorkKnowledgeDocument>),
        );
    };
    const pathOf = async (asked: string) => (await kb.getDocument(WORK, asked, PAVEL)).path;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        // The Work and the Organization of these documents are ids only.
        await dataSource.query('PRAGMA foreign_keys = OFF');
        ensureCanView = jest.fn().mockResolvedValue(undefined);
        const documents = dataSource.getRepository(WorkKnowledgeDocument);
        const dependencies: unknown[] = [new WorkKnowledgeDocumentRepository(documents)];
        dependencies[4] = { ensureCanView };
        kb = new KnowledgeBaseService(
            ...(dependencies as ConstructorParameters<typeof KnowledgeBaseService>),
        );
    });

    afterEach(() => dataSource.destroy());

    it('opens the document', async () => {
        const { id } = await seed('brand/voice.md');

        expect(await pathOf('brand/voice')).toBe('brand/voice.md');
        expect(await pathOf('brand/voice.md')).toBe('brand/voice.md');
        expect(await pathOf(id)).toBe('brand/voice.md');
    });

    it('prefers the document at exactly the path asked for', async () => {
        await seed('brand/voice.md');
        await seed('brand/voice');

        expect(await pathOf('brand/voice')).toBe('brand/voice');
    });

    it.each(['brand/voice.txt', 'brand/', 'voice', 'brand/tone'])(
        'finds nothing at %s',
        async (asked) => {
            await seed('brand/voice.md');
            await seed('brand/voice.txt.md');

            await expect(kb.getDocument(WORK, asked, PAVEL)).rejects.toMatchObject({
                status: 404,
                message: `KB document not found: ${asked}`,
            });
        },
    );

    it('asks first who may read the Work', async () => {
        await seed('brand/voice.md');
        ensureCanView.mockRejectedValue(new Error('not yours'));

        await expect(kb.getDocument(WORK, 'brand/voice', PAVEL)).rejects.toThrow('not yours');
    });

    it('keeps a withheld document from a model', async () => {
        await seed('brand/voice.md', { status: KbDocumentStatus.DRAFT });

        expect(await kb.getDocumentForModel(WORK, 'brand/voice', PAVEL)).toEqual({
            withheld: 'draft',
            path: 'brand/voice.md',
        });
    });

    it('opens a document of the Organization, also in a Work that inherits it', async () => {
        await seed('style/tone.md', { workId: null, organizationId: ORG });

        expect((await kb.getOrgDocument(ORG, 'style/tone'))?.path).toBe('style/tone.md');
        const inherited = await kb.getInheritedDocument(WORK, ORG, 'style/tone', PAVEL);
        expect(inherited.path).toBe('style/tone.md');
        await expect(kb.getDocument(WORK, 'style/tone', PAVEL)).rejects.toMatchObject({
            status: 404,
        });
    });
});
