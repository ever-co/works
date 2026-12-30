import { DataSource } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { TaskAttachmentRepository } from '../../database/repositories/task-side.repositories';
import { WorkKnowledgeUploadRepository } from '../../database/repositories/work-knowledge-upload.repository';
import { TaskAttachment } from '../../entities/task-attachment.entity';
import { WorkKnowledgeUpload } from '../../entities/work-knowledge-upload.entity';
import { readTaskInputFiles, readTaskInputUploads } from '../task-input-files';

const TASK = { id: 'task-1', workId: 'work-1' };

const attachment = (uploadId: string, minute: number, role: 'initial' | 'result' = 'initial') => ({
    uploadId,
    role,
    createdAt: new Date(Date.UTC(2026, 11, 24, 9, minute)),
});

const upload = (id: string, originalFilename: string) => ({
    id,
    originalFilename,
    mimeType: 'text/plain',
    // PostgreSQL gives a bigint as text.
    fileSize: '2048',
});

describe('readTaskInputFiles', () => {
    const attachments = { findByTaskId: jest.fn() };
    const uploads = { findByIds: jest.fn() };
    const sources = { attachments, uploads } as never;

    beforeEach(() => {
        attachments.findByTaskId.mockReset().mockResolvedValue([]);
        uploads.findByIds.mockReset().mockResolvedValue([]);
    });

    it('describes the files a person gave the Task, oldest first', async () => {
        attachments.findByTaskId.mockResolvedValue([attachment('b', 2), attachment('a', 1)]);
        uploads.findByIds.mockResolvedValue([upload('b', 'offer.txt'), upload('a', 'notes.txt')]);

        const files = await readTaskInputFiles(TASK, sources);

        expect(files).toEqual([
            { filename: 'notes.txt', mimeType: 'text/plain', sizeBytes: 2048 },
            { filename: 'offer.txt', mimeType: 'text/plain', sizeBytes: 2048 },
        ]);
    });

    it('takes the name a file was attached under, and that of the upload for an older row', async () => {
        const named = { ...attachment('a', 1), filename: 'offer-december.txt' };
        const older = { ...attachment('b', 2), filename: null };
        attachments.findByTaskId.mockResolvedValue([named, older]);
        uploads.findByIds.mockResolvedValue([upload('a', 'offer.txt'), upload('b', 'notes.txt')]);

        const files = await readTaskInputFiles(TASK, sources);

        expect(files.map((file) => file.filename)).toEqual(['offer-december.txt', 'notes.txt']);
    });

    it('leaves out what an earlier run attached as its result', async () => {
        attachments.findByTaskId.mockResolvedValue([
            attachment('a', 1),
            attachment('r', 2, 'result'),
        ]);

        await readTaskInputFiles(TASK, sources);

        expect(uploads.findByIds).toHaveBeenCalledWith('work-1', ['a']);
    });

    it('keeps a file without its name when the upload is not in the Work of the Task', async () => {
        const elsewhere = { ...attachment('elsewhere', 1), filename: 'plan.txt' };
        attachments.findByTaskId.mockResolvedValue([elsewhere]);

        const files = await readTaskInputFiles(TASK, sources);

        expect(uploads.findByIds).toHaveBeenCalledWith('work-1', ['elsewhere']);
        expect(files).toEqual([{ filename: null, mimeType: null, sizeBytes: null }]);
    });

    it('asks for nothing when the Task belongs to no Work', async () => {
        const files = await readTaskInputFiles({ id: 'task-1', workId: null }, sources);

        expect(files).toEqual([]);
        expect(attachments.findByTaskId).not.toHaveBeenCalled();
    });
});

/** On in-memory better-sqlite3 with the real repositories. */
describe('which files a Task names', () => {
    const WORK = '11111111-1111-4111-8111-111111111111';
    const OTHER_WORK = '22222222-2222-4222-8222-222222222222';
    const OFFER_TASK = '33333333-3333-4333-8333-333333333333';
    const OTHER_TASK = '44444444-4444-4444-8444-444444444444';
    let dataSource: DataSource;

    const attach = async (taskId: string, workId: string, originalFilename: string) => {
        const stored = await dataSource.getRepository(WorkKnowledgeUpload).save({
            workId,
            storageProvider: 'local-fs',
            storagePath: `kb/${originalFilename}`,
            originalFilename,
            mimeType: 'text/plain',
            fileSize: 12,
            sha256: 'a'.repeat(64),
        });
        await dataSource.getRepository(TaskAttachment).save({ taskId, uploadId: stored.id });
    };

    const sources = () => ({
        attachments: new TaskAttachmentRepository(dataSource.getRepository(TaskAttachment)),
        uploads: new WorkKnowledgeUploadRepository(dataSource.getRepository(WorkKnowledgeUpload)),
    });

    const namesOf = async (taskId: string): Promise<Array<string | null | undefined>> => {
        const files = await readTaskInputFiles({ id: taskId, workId: WORK }, sources());
        return files.map((file) => file.filename);
    };

    const openableNamesOf = async (taskId: string): Promise<Array<string | null | undefined>> => {
        const uploads = await readTaskInputUploads({ id: taskId, workId: WORK }, sources());
        return uploads.map((upload) => upload.filename);
    };

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        // The Task and the Work themselves are not what is under test.
        await dataSource.query('PRAGMA foreign_keys = OFF');
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('names its own files, not those of another Task of the same Work', async () => {
        await attach(OFFER_TASK, WORK, 'offer.txt');
        await attach(OTHER_TASK, WORK, 'salaries.txt');

        expect(await namesOf(OFFER_TASK)).toEqual(['offer.txt']);
        expect(await openableNamesOf(OFFER_TASK)).toEqual(['offer.txt']);
    });

    it('never gives the name of a file from another Work', async () => {
        await attach(OFFER_TASK, OTHER_WORK, 'salaries.txt');

        expect(await namesOf(OFFER_TASK)).toEqual([null]);
        expect(await openableNamesOf(OFFER_TASK)).toEqual([]);
    });
});
