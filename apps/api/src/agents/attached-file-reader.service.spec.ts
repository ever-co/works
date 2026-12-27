jest.mock('@ever-works/agent/agents', () => ({
    readFileText: async (_extractor: unknown, _file: unknown, readBytes: () => Promise<Buffer>) =>
        (await readBytes()).toString('utf-8'),
}));
jest.mock('@ever-works/agent/services', () => ({
    KnowledgeBaseService: class KnowledgeBaseService {},
    KnowledgeBaseBufferExtractorService: class KnowledgeBaseBufferExtractorService {},
}));
jest.mock('@ever-works/agent/tasks-domain', () => ({ TasksService: class TasksService {} }));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AttachedFileReaderService } from './attached-file-reader.service';

describe('AttachedFileReaderService', () => {
    const listInputUploads = jest.fn();
    const getUploadBytes = jest.fn();
    const reader = new AttachedFileReaderService(
        { listInputUploads } as never,
        { getUploadBytes } as never,
        {} as never,
    );
    const run = { agentId: 'agent-1', userId: 'person-1', taskId: 'task-1' };

    beforeEach(() => {
        listInputUploads.mockReset().mockResolvedValue([
            {
                attachmentId: 'row-1',
                uploadId: 'upload-1',
                workId: 'work-1',
                filename: 'prices.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 2048,
            },
        ]);
        getUploadBytes.mockReset().mockResolvedValue({ buffer: Buffer.from('Basic 10') });
    });

    it('opens the files of the Task the run works on, as the person of the run', async () => {
        const files = await reader.filesOf(run);

        expect(listInputUploads).toHaveBeenCalledWith('person-1', 'task-1');
        expect(files).toHaveLength(1);
        expect(files[0]).toMatchObject({ id: 'row-1', filename: 'prices.pdf' });
        expect(getUploadBytes).not.toHaveBeenCalled();
        await expect(files[0].readText()).resolves.toBe('Basic 10');
        expect(getUploadBytes).toHaveBeenCalledWith('work-1', 'upload-1', 'person-1');
    });

    it('has no files for a run without a Task', async () => {
        await expect(reader.filesOf({ ...run, taskId: undefined })).resolves.toEqual([]);
        expect(listInputUploads).not.toHaveBeenCalled();
    });

    it('passes on both refusals: the Task is hidden, the Work may not be viewed', async () => {
        getUploadBytes.mockRejectedValue(new ForbiddenException());
        const [file] = await reader.filesOf(run);
        await expect(file.readText()).rejects.toBeInstanceOf(ForbiddenException);

        listInputUploads.mockRejectedValue(new NotFoundException());
        await expect(reader.filesOf(run)).rejects.toBeInstanceOf(NotFoundException);
    });
});
