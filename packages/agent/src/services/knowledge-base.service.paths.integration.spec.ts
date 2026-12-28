import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/_entities-inventory';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';
import { KbDocumentClass } from '../entities/kb-types';
import { User } from '../entities/user.entity';
import { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import { Work } from '../entities/work.entity';
import { KnowledgeBaseService } from './knowledge-base.service';

const ORG = '00000000-0000-4000-8000-0000000000a1';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000a2';
const OWNER = 'user-1';

/** The path rules of a new document, on a real (in-memory) database. */
describe('KnowledgeBaseService: one file per document', () => {
    let dataSource: DataSource;
    let kb: KnowledgeBaseService;
    let workId: string;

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

        const users = dataSource.getRepository(User);
        const user = await users.save(
            users.create({
                username: 'marie',
                email: 'marie@example.com',
                password: 'x',
            } as Partial<User>),
        );
        const works = dataSource.getRepository(Work);
        const work = await works.save(
            works.create({ userId: user.id, name: 'Shop', slug: 'shop', description: 'Shop' }),
        );
        workId = work.id;

        const args: unknown[] = new Array(9).fill(undefined);
        args[0] = new WorkKnowledgeDocumentRepository(
            dataSource.getRepository(WorkKnowledgeDocument),
        );
        args[4] = { ensureCanEdit: jest.fn(), ensureCanView: jest.fn() };
        args[8] = { log: jest.fn() };
        kb = new (KnowledgeBaseService as unknown as new (...a: unknown[]) => KnowledgeBaseService)(
            ...args,
        );
    });

    beforeEach(() => dataSource.getRepository(WorkKnowledgeDocument).clear());
    afterAll(() => dataSource.destroy());

    const addToOrganization = async (path: string, organizationId = ORG): Promise<string> => {
        const doc = await kb.createOrgDocument(organizationId, OWNER, {
            path,
            title: path,
            class: KbDocumentClass.LEGAL,
            body: path,
        });
        return doc.path;
    };
    const addToWork = async (path: string, exactPath = false): Promise<string> => {
        const doc = await kb.createDocument(
            {
                workId,
                userId: OWNER,
                path,
                title: path,
                class: KbDocumentClass.BRAND,
                body: path,
            },
            { exactPath },
        );
        return doc.path;
    };

    describe('of an Organization', () => {
        it('gives the second page at a path the next free name', async () => {
            expect(await addToOrganization('legal/terms.md')).toBe('legal/terms.md');
            expect(await addToOrganization('legal/terms.md')).toBe('legal/terms-2.md');
            expect(await addToOrganization('legal/terms.md')).toBe('legal/terms-3.md');
        });

        it('looks at its own documents only', async () => {
            await addToOrganization('brand/voice.md', OTHER_ORG);
            await addToWork('brand/voice.md');

            expect(await addToOrganization('brand/voice.md')).toBe('brand/voice.md');
            await addToOrganization('brand/logo.md');
            expect(await addToWork('brand/logo.md')).toBe('brand/logo.md');
        });

        it('refuses a page under another page, and renames one that would be a folder', async () => {
            await addToOrganization('legal/terms.md');
            await expect(addToOrganization('legal/terms.md/eu.md')).rejects.toMatchObject({
                response: { statusCode: 409, code: 'KbPathNesting' },
            });

            await addToOrganization('legal/privacy.md/eu.md');
            expect(await addToOrganization('legal/privacy.md')).toBe('legal/privacy-2.md');
        });

        it('renames a page that would write the metadata file of another one', async () => {
            await addToOrganization('legal/terms.md');
            expect(await addToOrganization('legal/terms.txt')).toBe('legal/terms-2.txt');
            expect(await addToOrganization('legal/terms.v2.md')).toBe('legal/terms.v2.md');
        });

        it('refuses a path that names the same file in another way', async () => {
            await addToOrganization('legal/terms.md');
            await expect(addToOrganization('legal/./terms.md')).rejects.toMatchObject({
                response: { statusCode: 400, code: 'KbPathInvalid' },
            });
        });

        it('keeps a path that is not in a folder of a class', async () => {
            expect(await addToOrganization('memory/3f2a-notes.md')).toBe('memory/3f2a-notes.md');
            expect(await addToOrganization('terms.md')).toBe('terms.md');
        });
    });

    describe('of a Work', () => {
        it('renames a document that would write the metadata file of another one', async () => {
            await addToWork('brand/voice.md');
            expect(await addToWork('brand/voice.txt')).toBe('brand/voice-2.txt');
            expect(await addToWork('brand/voice')).toBe('brand/voice-3');
        });

        it('refuses it for a caller that asked for exactly this path', async () => {
            await addToWork('brand/voice.md');
            await expect(addToWork('brand/voice.txt', true)).rejects.toMatchObject({
                response: { statusCode: 409, code: 'KbPathTaken', path: 'brand/voice.md' },
            });
        });

        it('refuses a move onto the metadata file of another document', async () => {
            await addToWork('brand/voice.txt');
            const logo = await kb.createDocument({
                workId,
                userId: OWNER,
                path: 'brand/logo.md',
                title: 'Logo',
                class: KbDocumentClass.BRAND,
                body: 'Logo',
            });
            await expect(
                kb.moveDocument(workId, logo.id, OWNER, { path: 'brand/voice.md' }),
            ).rejects.toMatchObject({ response: { statusCode: 409, code: 'KbPathTaken' } });
        });
    });
});
