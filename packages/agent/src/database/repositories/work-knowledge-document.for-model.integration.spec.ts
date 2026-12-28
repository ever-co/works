import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';
import { createGetKbDocumentTool } from '../../agents/agent-tools-kb-document';
import { KbDocumentClass, KbDocumentStatus, KbReviewState } from '../../entities/kb-types';
import { User } from '../../entities/user.entity';
import { WorkKnowledgeDocument } from '../../entities/work-knowledge-document.entity';
import { Work } from '../../entities/work.entity';
import { KnowledgeBaseService } from '../../services/knowledge-base.service';
import { WorkKnowledgeDocumentRepository } from './work-knowledge-document.repository';

/** What an Agent finds with `getKbDocument`, on a real (in-memory) better-sqlite3 database. */
describe('the documents of a Work for a model (integration)', () => {
    let dataSource: DataSource;
    let knowledgeBase: KnowledgeBaseService;
    let personId: string;
    let workId: string;
    let read: (slug?: string) => Promise<unknown>;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();

        const users = dataSource.getRepository(User);
        const person = await users.save(
            users.create({
                username: 'lena',
                email: 'lena@example.com',
                password: 'x',
            } as Partial<User>),
        );
        personId = person.id;
        const works = dataSource.getRepository(Work);
        const makeWork = async (slug: string): Promise<string> => {
            const work = works.create({
                userId: personId,
                name: slug,
                slug,
                description: slug,
            } as Partial<Work>);
            return (await works.save(work)).id;
        };
        workId = await makeWork('bakery');
        const otherWorkId = await makeWork('client-site');

        const documents = dataSource.getRepository(WorkKnowledgeDocument);
        const seed = (path: string, fields: Partial<WorkKnowledgeDocument> = {}) =>
            documents.save(
                documents.create({
                    workId,
                    path,
                    slug: path.replace(/\W+/g, '-'),
                    title: path,
                    kbDocumentClass: KbDocumentClass.FREEFORM,
                    status: KbDocumentStatus.ACTIVE,
                    metadata: { body: `Text of ${path}` },
                    ...fields,
                } as Partial<WorkKnowledgeDocument>),
            );
        const runAt = '2026-12-24T09:00:00.000Z';
        await seed('old.md');
        await seed('accepted.md', { reviewState: KbReviewState.ACCEPTED });
        await seed('kept.md', {
            consolidation: { state: 'promoted', reason: 'like "state":"superseded"', runAt },
        });
        await seed('waits.md', { reviewState: KbReviewState.PROPOSED });
        await seed('draft.md', { status: KbDocumentStatus.DRAFT });
        await seed('archived.md', { status: KbDocumentStatus.ARCHIVED });
        await seed('merged.md', {
            consolidation: { state: 'superseded', reason: 'the same text twice', runAt },
        });
        await seed('elsewhere.md', { workId: otherWorkId });

        const ensureCanView = async (_workId: string, userId: string): Promise<void> => {
            if (userId !== personId) throw new ForbiddenException('no');
        };
        knowledgeBase = Object.create(KnowledgeBaseService.prototype) as KnowledgeBaseService;
        Object.assign(knowledgeBase, {
            ownershipService: { ensureCanView },
            documentRepository: new WorkKnowledgeDocumentRepository(documents),
        });
        const tool = createGetKbDocumentTool(knowledgeBase, { workId, userId: personId });
        read = async (slug) => tool.invoke({ slug });
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('lists the accepted, active documents that no merged one replaced', async () => {
        const answer = (await read()) as { documents: Array<{ path: string }> };

        const paths = answer.documents.map((document) => document.path).sort();
        expect(paths).toEqual(['accepted.md', 'kept.md', 'old.md']);
    });

    it('reads the text of one of them', async () => {
        expect(await read('accepted.md')).toEqual({
            slug: 'accepted.md',
            title: 'accepted.md',
            body: 'Text of accepted.md',
        });
    });

    it.each([
        ['waits.md', 'waits for review by a person'],
        ['draft.md', 'is a draft'],
        ['archived.md', 'is archived'],
        ['merged.md', 'was replaced by a merged document'],
    ])('does not read %s and says why', async (path, words) => {
        expect(await read(path)).toEqual({
            error: `The document "${path}" ${words}, so it was not read.`,
        });
    });

    it('answers for a document of another Work as for one that is not there', async () => {
        expect(await read('elsewhere.md')).toMatchObject({
            message: expect.stringContaining('no document with the path or id "elsewhere.md"'),
        });
    });

    describe('a search', () => {
        const search = async (asked: Parameters<typeof knowledgeBase.listDocumentsForModel>[2]) => {
            const found = await knowledgeBase.listDocumentsForModel(workId, personId, asked);
            const paths = found.items.map((item) => item.path).sort();
            return { paths, total: found.total, leftOut: found.leftOut };
        };
        const near = (...paths: string[]) =>
            jest.spyOn(knowledgeBase, 'semanticSearch').mockImplementation(async () => {
                const { items } = await knowledgeBase.listDocuments(workId, personId);
                const chunks = paths.map((path) => ({
                    documentId: items.find((item) => item.path === path)?.id,
                }));
                return chunks as Awaited<ReturnType<typeof knowledgeBase.semanticSearch>>;
            });

        afterEach(() => jest.restoreAllMocks());

        it.each([
            ['everything', {}, ['accepted.md', 'kept.md', 'old.md'], 4],
            ['a word in a readable title', { q: 'accepted' }, ['accepted.md'], 0],
            ['a word in a withheld title', { q: 'Waits' }, [], 1],
            ['drafts', { status: KbDocumentStatus.DRAFT }, [], 1],
            ['a class nothing is in', { class: KbDocumentClass.LEGAL }, [], 0],
        ])(
            'for %s gives what a model may read and counts the rest',
            async (_name, asked, paths, leftOut) => {
                expect(await search(asked)).toEqual({ paths, total: paths.length, leftOut });
            },
        );

        it('counts the rest when the answer is cut to a limit', async () => {
            expect(await search({ limit: 1 })).toMatchObject({ total: 3, leftOut: 4 });
        });

        it('counts a document that is only near in meaning', async () => {
            near('accepted.md', 'waits.md', 'draft.md');

            expect(await search({ q: 'accepted' })).toEqual({
                paths: ['accepted.md'],
                total: 1,
                leftOut: 2,
            });
        });

        it('counts a document once that has the word and is near in meaning', async () => {
            near('waits.md');

            expect(await search({ q: 'waits' })).toEqual({ paths: [], total: 0, leftOut: 1 });
        });

        it('is refused to a person who may not view the Work', async () => {
            await expect(
                knowledgeBase.listDocumentsForModel(workId, 'somebody-else', {}),
            ).rejects.toThrow(ForbiddenException);
        });
    });

    it('still gives a person every document', async () => {
        const { total } = await knowledgeBase.listDocuments(workId, personId);

        expect(total).toBe(7);
        await expect(
            knowledgeBase.getDocument(workId, 'waits.md', personId),
        ).resolves.toMatchObject({ body: 'Text of waits.md' });
    });

    it('checks the person before it says anything about a document', async () => {
        await expect(
            knowledgeBase.getDocumentForModel(workId, 'waits.md', 'somebody-else'),
        ).rejects.toThrow(ForbiddenException);
    });
});
