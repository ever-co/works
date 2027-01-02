import { DataSource, Repository } from 'typeorm';
import { KB_LIBRARY_PINS_MAX_PER_USER, KB_LIBRARY_UNFILED } from '@ever-works/contracts';
import { ENTITIES } from '../../database/_entities-inventory';
import { KnowledgeDocumentReaderState } from '../../entities/knowledge-document-reader-state.entity';
import { MemoryFolder, MemoryFolderScope } from '../../entities/memory-folder.entity';
import { User } from '../../entities/user.entity';
import { Work } from '../../entities/work.entity';
import { WorkKnowledgeDocument } from '../../entities/work-knowledge-document.entity';
import { KbDocumentClass, KbDocumentStatus } from '../../entities/kb-types';
import { KnowledgeDocumentReaderStateRepository } from '../../database/repositories/knowledge-document-reader-state.repository';
import { MemoryFolderRepository } from '../../database/repositories/memory-folder.repository';
import { WorkKnowledgeDocumentRepository } from '../../database/repositories/work-knowledge-document.repository';
import type { ActivityLogService } from '../../activity-log/activity-log.service';
import type { WorkRepository } from '../../database/repositories/work.repository';
import type { KnowledgeBaseService } from '../knowledge-base.service';
import { KnowledgeLibraryService, type KnowledgeLibraryActor } from '../knowledge-library.service';
import { KnowledgeReaderStateService } from '../knowledge-reader-state.service';
import type { MemoryFoldersService } from '../memory-folders.service';
import type { WorkOwnershipService } from '../work-ownership.service';

/**
 * Read state and pins of the knowledge library, through the library service
 * and against a real SQL engine: what one person sees after they (or a
 * teammate, or an Agent) did something.
 */
describe('Knowledge library read state and pins', () => {
    const ORG = '00000000-0000-0000-0000-00000000000a';

    let dataSource: DataSource;
    let documents: WorkKnowledgeDocumentRepository;
    let states: Repository<KnowledgeDocumentReaderState>;
    let folders: MemoryFolderRepository;
    let library: KnowledgeLibraryService;
    let nina: KnowledgeLibraryActor;
    let omar: KnowledgeLibraryActor;
    let workId: string;
    const logActivity = jest.fn();

    beforeEach(async () => {
        logActivity.mockReset();
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        documents = new WorkKnowledgeDocumentRepository(
            dataSource.getRepository(WorkKnowledgeDocument),
        );
        states = dataSource.getRepository(KnowledgeDocumentReaderState);
        folders = new MemoryFolderRepository(dataSource.getRepository(MemoryFolder));

        const users = dataSource.getRepository(User);
        const makeActor = async (name: string): Promise<KnowledgeLibraryActor> => {
            const user = await users.save(
                users.create({
                    username: name,
                    email: `${name}@example.com`,
                    password: 'x',
                } as Partial<User>),
            );
            return { userId: user.id, organizationId: ORG, canManageOrganization: false };
        };
        nina = await makeActor('nina');
        omar = await makeActor('omar');

        const works = dataSource.getRepository(Work);
        const work = await works.save(
            works.create({
                userId: nina.userId,
                name: 'Support',
                slug: 'support',
                description: 'Support',
            } as Partial<Work>),
        );
        workId = work.id;

        library = new KnowledgeLibraryService(
            documents,
            {
                listOrganizationFolders: (id: string) => folders.listByOrganization(id),
            } as unknown as MemoryFoldersService,
            {} as KnowledgeBaseService,
            { getUserRole: async () => null } as unknown as WorkOwnershipService,
            {
                findIdNamesByOrganization: async () => [{ id: workId, name: 'Support' }],
            } as unknown as WorkRepository,
            { log: logActivity } as unknown as ActivityLogService,
            undefined,
            new KnowledgeReaderStateService(
                new KnowledgeDocumentReaderStateRepository(states),
                documents,
            ),
        );
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    const seed = (slug: string, overrides: Partial<WorkKnowledgeDocument> = {}) =>
        documents.create({
            workId,
            path: `freeform/${slug}.md`,
            slug,
            title: slug,
            kbDocumentClass: KbDocumentClass.FREEFORM,
            status: KbDocumentStatus.ACTIVE,
            ...overrides,
        });

    const seedFolder = (name: string, path: string, parentId: string | null = null) =>
        folders.create({
            userId: nina.userId,
            name,
            path,
            parentId,
            scope: MemoryFolderScope.ORGANIZATION,
            organizationId: ORG,
        });

    const readStates = async (actor: KnowledgeLibraryActor) => {
        const { documents: rows } = await library.list(actor, { sort: 'title' });
        return Object.fromEntries(rows.map((row) => [row.slug, row.readState]));
    };

    it('shows a document as new, read once opened, and updated after an Agent rewrote it', async () => {
        const doc = await seed('refunds');
        expect(await library.list(nina)).toMatchObject({
            unreadCount: 1,
            documents: [{ readState: 'new' }],
        });

        await library.markRead(nina, doc.id, 1);
        expect(await library.list(nina)).toMatchObject({
            unreadCount: 0,
            documents: [{ readState: 'read' }],
        });

        await documents.bumpRevision(doc.id);
        expect(await readStates(nina)).toEqual({ refunds: 'updated' });
        // A teammate who never opened it still sees it as new.
        expect(await readStates(omar)).toEqual({ refunds: 'new' });
    });

    it('records the version the person saw, not the one written while they were reading', async () => {
        const doc = await seed('refunds');
        await documents.bumpRevision(doc.id);

        await expect(library.markRead(nina, doc.id, 1)).resolves.toMatchObject({
            readState: 'updated',
            revision: 2,
        });
        // A revision that does not exist yet cannot be read in advance.
        await library.markRead(nina, doc.id, 99);
        await documents.bumpRevision(doc.id);
        expect(await readStates(nina)).toEqual({ refunds: 'updated' });
    });

    it('marks a read document as unread: updated, never new again', async () => {
        const doc = await seed('refunds');
        await library.markRead(nina, doc.id);

        await expect(library.markUnread(nina, doc.id)).resolves.toMatchObject({
            readState: 'updated',
        });
    });

    it('raises the dot of a folder for anything unread below it, and of Unfiled', async () => {
        const playbooks = await seedFolder('Playbooks', '/Playbooks');
        const support = await seedFolder('Support', '/Playbooks/Support', playbooks.id);
        const deep = await seed('deep', { folderId: support.id });
        const loose = await seed('loose');
        await seed('archived', { status: KbDocumentStatus.ARCHIVED });

        expect(await library.tree(nina)).toMatchObject({
            hasUnread: true,
            unreadCount: 2,
            unfiled: { hasUnread: true },
            folders: [{ hasUnread: true, children: [{ hasUnread: true }] }],
        });

        await library.markRead(nina, deep.id);
        expect(await library.tree(nina)).toMatchObject({
            unreadCount: 1,
            unfiled: { hasUnread: true },
            folders: [{ hasUnread: false, children: [{ hasUnread: false }] }],
        });

        await library.markRead(nina, loose.id);
        expect(await library.tree(nina)).toMatchObject({ hasUnread: false, unreadCount: 0 });
    });

    it('marks a folder with its subfolders as read, for one person, and takes it back exactly', async () => {
        const playbooks = await seedFolder('Playbooks', '/Playbooks');
        const support = await seedFolder('Support', '/Playbooks/Support', playbooks.id);
        const seen = await seed('a-seen-before', { folderId: playbooks.id });
        await library.markRead(nina, seen.id);
        await documents.bumpRevision(seen.id);
        const pinned = await seed('b-never-opened', { folderId: support.id });
        await library.pin(nina, pinned.id);
        await seed('c-elsewhere');

        const result = await library.markFolderRead(nina, playbooks.id);

        expect(result.marked).toBe(2);
        expect(await readStates(nina)).toEqual({
            'a-seen-before': 'read',
            'b-never-opened': 'read',
            'c-elsewhere': 'new',
        });
        expect((await library.list(omar)).unreadCount).toBe(3);

        // Somebody else cannot take it back, and the person can.
        await expect(library.undoFolderRead(omar, result.undo)).resolves.toEqual({ restored: 0 });
        await expect(library.undoFolderRead(nina, result.undo)).resolves.toEqual({ restored: 2 });
        expect(await readStates(nina)).toEqual({
            'a-seen-before': 'updated',
            'b-never-opened': 'new',
            'c-elsewhere': 'new',
        });
        expect((await library.list(nina)).pinned).toHaveLength(1);
        const row = await states.findOneByOrFail({ userId: nina.userId, documentId: seen.id });
        expect(row.lastReadRevision).toBe(1);
    });

    it('leaves a document alone that was read at a newer version before the undo', async () => {
        const doc = await seed('refunds');
        const { undo } = await library.markFolderRead(nina, KB_LIBRARY_UNFILED);
        await documents.bumpRevision(doc.id);
        await library.markRead(nina, doc.id);

        await expect(library.undoFolderRead(nina, undo)).resolves.toEqual({ restored: 0 });
        expect(await readStates(nina)).toEqual({ refunds: 'read' });
    });

    it('marks the whole library when no folder is given and refuses a folder of nobody', async () => {
        for (let index = 0; index < 105; index++) await seed(`doc-${index}`);

        await expect(library.markFolderRead(nina)).resolves.toMatchObject({ marked: 105 });
        expect((await library.list(nina)).unreadCount).toBe(0);
        await expect(
            library.markFolderRead(nina, '00000000-0000-0000-0000-0000000000ff'),
        ).rejects.toMatchObject({ status: 404 });
    });

    it('lists the pins of the person first, latest pin on top, under the same filters', async () => {
        const voice = await seed('voice');
        const refunds = await seed('refunds');
        await seed('weekly');
        await library.pin(nina, voice.id);
        await states.update({ documentId: voice.id }, { pinnedAt: new Date('2026-01-01') });
        await library.pin(nina, refunds.id);

        const slugsOf = (rows: Array<{ slug: string }> = []) => rows.map((row) => row.slug);
        const page = await library.list(nina, { sort: 'title' });
        expect(slugsOf(page.pinned)).toEqual(['refunds', 'voice']);
        // The usual order, paging and total do not depend on pins.
        expect(slugsOf(page.documents)).toEqual(['refunds', 'voice', 'weekly']);
        expect(page.total).toBe(3);
        expect(slugsOf((await library.list(nina, { q: 'voi' })).pinned)).toEqual(['voice']);
        expect((await library.list(omar)).pinned).toEqual([]);

        const first = await library.list(nina, { limit: 1 });
        const second = await library.list(nina, { limit: 1, cursor: first.nextCursor ?? '' });
        expect(second.pinned).toBeUndefined();

        await library.unpin(nina, refunds.id);
        expect(slugsOf((await library.list(nina)).pinned)).toEqual(['voice']);
    });

    it('refuses one pin more than the limit and accepts it after an unpin', async () => {
        const docs: WorkKnowledgeDocument[] = [];
        for (let index = 0; index <= KB_LIBRARY_PINS_MAX_PER_USER; index++) {
            docs.push(await seed(`doc-${index}`));
        }
        const extra = docs[KB_LIBRARY_PINS_MAX_PER_USER];
        for (const doc of docs.slice(0, KB_LIBRARY_PINS_MAX_PER_USER)) {
            await library.pin(nina, doc.id);
        }

        await expect(library.pin(nina, extra.id)).rejects.toMatchObject({
            status: 422,
            response: { code: 'PinLimitReached' },
        });
        // Pinning what is pinned already is not a new pin.
        await expect(library.pin(nina, docs[0].id)).resolves.toMatchObject({
            documentId: docs[0].id,
        });
        await library.unpin(nina, docs[0].id);
        await expect(library.pin(nina, extra.id)).resolves.toMatchObject({
            documentId: extra.id,
        });
    });

    it('answers 404 for a document outside the library and writes no activity for personal marks', async () => {
        const works = dataSource.getRepository(Work);
        const foreign = await works.save(
            works.create({
                userId: omar.userId,
                name: 'Elsewhere',
                slug: 'elsewhere',
                description: 'Elsewhere',
            } as Partial<Work>),
        );
        const outside = await seed('outside', { workId: foreign.id });
        const doc = await seed('refunds');

        await expect(library.markRead(nina, outside.id)).rejects.toMatchObject({ status: 404 });
        await expect(library.pin(nina, outside.id)).rejects.toMatchObject({ status: 404 });

        await library.markRead(nina, doc.id);
        await library.markUnread(nina, doc.id);
        await library.pin(nina, doc.id);
        await library.unpin(nina, doc.id);
        await library.markFolderRead(nina);
        expect(logActivity).not.toHaveBeenCalled();
    });
});
