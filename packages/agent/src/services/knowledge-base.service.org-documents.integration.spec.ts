import { DataSource, Repository } from 'typeorm';
import { ENTITIES } from '../database/_entities-inventory';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';
import { ActivityActionType } from '../entities/activity-log.types';
import { KbDocumentClass, KbDocumentStatus, KbLockMode } from '../entities/kb-types';
import { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import { KnowledgeBaseService } from './knowledge-base.service';

const ORG = '00000000-0000-4000-8000-0000000000a1';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000a2';
const ADMIN = 'user-1';

/** Reading, editing and deleting one document of an Organization, on a real (in-memory) database. */
describe('KnowledgeBaseService: one document of an Organization', () => {
    let dataSource: DataSource;
    let documents: Repository<WorkKnowledgeDocument>;
    let kb: KnowledgeBaseService;
    let docId: string;
    const activityLog = { log: jest.fn() };
    const fanout = jest.fn();

    /** What the repositories of the Works were asked to do, in order. */
    const mirrored = (): string[] =>
        fanout.mock.calls.map(([run]) => `${run.operation} ${run.path}`);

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
            {
                activityLog,
                orgOverlayDispatcher: { dispatchKbOrgOverlayFanout: fanout },
                workRepository: { findIdsByOrganization: async () => ['work-1'] },
            },
        );
    });

    beforeEach(async () => {
        await documents.clear();
        const doc = await kb.createOrgDocument(ORG, ADMIN, {
            path: 'legal/terms.md',
            title: 'Terms',
            class: KbDocumentClass.LEGAL,
            body: 'Our old address.',
        });
        docId = doc.id;
        jest.clearAllMocks();
    });

    afterAll(() => dataSource.destroy());

    it('is found by its id and by its path, in its own Organization only', async () => {
        expect((await kb.getOrgDocument(ORG, docId))?.body).toBe('Our old address.');
        expect((await kb.getOrgDocument(ORG, 'legal/terms.md'))?.id).toBe(docId);
        expect(await kb.getOrgDocument(OTHER_ORG, docId)).toBeNull();
        expect(await kb.getOrgDocument(OTHER_ORG, 'legal/terms.md')).toBeNull();
    });

    it('hands a new text to every Work', async () => {
        const edited = await kb.editOrgDocument(ORG, docId, ADMIN, { body: 'Our new address.' });
        expect(edited?.body).toBe('Our new address.');
        expect(mirrored()).toEqual(['upsert legal/terms.md']);
    });

    it('refuses a text written on an older version', async () => {
        const opened = await kb.getOrgDocument(ORG, docId);
        const baseContentHash = opened?.contentHash;
        await kb.editOrgDocument(ORG, docId, ADMIN, { body: 'From Paul.' }, { baseContentHash });
        await expect(
            kb.editOrgDocument(ORG, docId, ADMIN, { body: 'From Marie.' }, { baseContentHash }),
        ).rejects.toMatchObject({ response: { code: 'KbContentConflict' } });
        expect((await kb.getOrgDocument(ORG, docId))?.body).toBe('From Paul.');
    });

    it('takes an archived document away from every Work, and brings it back', async () => {
        const archived = await kb.editOrgDocument(ORG, docId, ADMIN, {
            status: KbDocumentStatus.ARCHIVED,
            title: 'Terms of 2025',
        });
        expect(archived).toMatchObject({ status: 'archived', title: 'Terms of 2025' });
        expect(mirrored()).toEqual(['delete legal/terms.md']);

        const restored = await kb.editOrgDocument(ORG, docId, ADMIN, {
            status: KbDocumentStatus.ACTIVE,
        });
        expect(restored?.status).toBe('active');
        expect(mirrored()).toEqual(['delete legal/terms.md', 'upsert legal/terms.md']);
        const row = await documents.findOneByOrFail({ id: docId });
        expect(row.archivedAt).toBeNull();
    });

    it('keeps a draft out of the Works until it is published', async () => {
        const draft = await kb.createOrgDocument(ORG, ADMIN, {
            path: 'style/tone.md',
            title: 'Tone',
            class: KbDocumentClass.STYLE,
            body: '',
            status: KbDocumentStatus.DRAFT,
        });
        await kb.editOrgDocument(ORG, draft.id, ADMIN, { body: 'We write short sentences.' });
        expect(mirrored()).toEqual([]);

        await kb.editOrgDocument(ORG, draft.id, ADMIN, { status: KbDocumentStatus.ACTIVE });
        await kb.editOrgDocument(ORG, draft.id, ADMIN, { status: KbDocumentStatus.DRAFT });
        expect(mirrored()).toEqual(['upsert style/tone.md', 'delete style/tone.md']);
    });

    it('brings an archived draft back as a draft, and publishes it only when asked to', async () => {
        const draft = await kb.createOrgDocument(ORG, ADMIN, {
            path: 'legal/travel.md',
            title: 'Travel',
            class: KbDocumentClass.LEGAL,
            body: 'Half a policy.',
            status: KbDocumentStatus.DRAFT,
        });
        const archived = await kb.editOrgDocument(ORG, draft.id, ADMIN, {
            status: KbDocumentStatus.ARCHIVED,
        });
        expect(archived?.archivedFromStatus).toBe('draft');

        const restored = await kb.unarchiveOrgDocument(ORG, draft.id, ADMIN);
        expect(restored?.document.status).toBe('draft');
        expect(mirrored()).not.toContain('upsert legal/travel.md');

        await kb.editOrgDocument(ORG, draft.id, ADMIN, { status: KbDocumentStatus.ARCHIVED });
        const published = await kb.editOrgDocument(ORG, draft.id, ADMIN, {
            status: KbDocumentStatus.ACTIVE,
        });
        expect(published?.status).toBe('active');
        expect(mirrored()).toContain('upsert legal/travel.md');
    });

    it('deletes it for good, with an entry in the activity log', async () => {
        expect(await kb.deleteOrgDocument(ORG, docId, ADMIN)).toBe(true);
        expect(await kb.getOrgDocument(ORG, docId)).toBeNull();
        expect(mirrored()).toEqual(['delete legal/terms.md']);
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({ actionType: ActivityActionType.KB_DOCUMENT_DELETED }),
        );
    });

    it('leaves a document of another Organization alone', async () => {
        expect(await kb.deleteOrgDocument(OTHER_ORG, docId, ADMIN)).toBe(false);
        expect(await kb.editOrgDocument(OTHER_ORG, docId, ADMIN, { title: 'Mine' })).toBeNull();
        expect((await kb.getOrgDocument(ORG, docId))?.title).toBe('Terms');
        expect(fanout).not.toHaveBeenCalled();
    });

    it('keeps a locked document', async () => {
        await documents.update(docId, { locked: true, lockMode: KbLockMode.FULL });
        await expect(kb.deleteOrgDocument(ORG, docId, ADMIN)).rejects.toMatchObject({
            status: 403,
        });
        const editAndArchive = { title: 'New', status: KbDocumentStatus.ARCHIVED };
        await expect(kb.editOrgDocument(ORG, docId, ADMIN, editAndArchive)).rejects.toMatchObject({
            status: 403,
        });
        const archiveOnly = { status: KbDocumentStatus.ARCHIVED };
        await expect(kb.editOrgDocument(ORG, docId, ADMIN, archiveOnly)).rejects.toMatchObject({
            status: 403,
        });
        expect((await kb.getOrgDocument(ORG, docId))?.status).toBe('active');
        expect(fanout).not.toHaveBeenCalled();
    });
});
