import { readTaskInputFiles } from '../task-input-files';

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

    it('leaves out what an earlier run attached as its result', async () => {
        attachments.findByTaskId.mockResolvedValue([
            attachment('a', 1),
            attachment('r', 2, 'result'),
        ]);

        await readTaskInputFiles(TASK, sources);

        expect(uploads.findByIds).toHaveBeenCalledWith('work-1', ['a']);
    });

    it('keeps a file without its name when the upload is not in the Work of the Task', async () => {
        attachments.findByTaskId.mockResolvedValue([attachment('elsewhere', 1)]);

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
