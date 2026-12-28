jest.mock('@ever-works/agent/agents', () => ({
    ATTACHED_FILE_MAX_BYTES: 100,
    readFileText: async (_extractor: unknown, _file: unknown, readBytes: () => Promise<Buffer>) =>
        (await readBytes()).toString('utf-8'),
}));
jest.mock('@ever-works/agent/conversations', () => ({
    ConversationMessageService: class ConversationMessageService {},
}));
jest.mock('@ever-works/agent/services', () => ({
    KnowledgeBaseService: class KnowledgeBaseService {},
    KnowledgeBaseBufferExtractorService: class KnowledgeBaseBufferExtractorService {},
}));
jest.mock('@ever-works/agent/tasks-domain', () => ({ TasksService: class TasksService {} }));
jest.mock('../uploads/uploads.service', () => ({ UploadsService: class UploadsService {} }));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AttachedFileReaderService } from './attached-file-reader.service';

describe('AttachedFileReaderService', () => {
    const listInputUploads = jest.fn();
    const getUploadBytes = jest.fn();
    const listConversationUploads = jest.fn();
    const getObject = jest.fn();
    const reader = new AttachedFileReaderService(
        { listInputUploads } as never,
        { getUploadBytes } as never,
        {} as never,
        { listConversationUploads } as never,
        { getBackend: async () => ({ getObject }) } as never,
    );
    const addedAt = new Date('2026-12-28T09:00:00Z');
    const taskRun = { agentId: 'agent-1', userId: 'person-1', taskId: 'task-1' };
    const reply = { agentId: 'agent-1', userId: 'person-1', conversationMessageId: 'message-1' };

    beforeEach(() => {
        listInputUploads.mockReset().mockResolvedValue([
            {
                attachmentId: 'row-1',
                uploadId: 'upload-1',
                workId: 'work-1',
                filename: 'prices.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 2048,
                addedAt,
            },
        ]);
        getUploadBytes.mockReset().mockResolvedValue({ buffer: Buffer.from('Basic 10') });
        listConversationUploads.mockReset().mockResolvedValue([
            {
                id: 'message-1/1',
                sentAt: addedAt,
                filename: 'contract.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 50,
                storagePath: 'person-1/abc.pdf',
            },
        ]);
        getObject.mockReset().mockResolvedValue({ buffer: Buffer.from('We agree') });
    });

    it('opens the files of the Task the run works on, as the person of the run', async () => {
        const files = await reader.filesOf(taskRun);

        expect(listInputUploads).toHaveBeenCalledWith('person-1', 'task-1');
        expect(files).toHaveLength(1);
        expect(files[0]).toMatchObject({ id: 'row-1', filename: 'prices.pdf', addedAt });
        expect(getUploadBytes).not.toHaveBeenCalled();
        await expect(files[0].readText()).resolves.toBe('Basic 10');
        expect(getUploadBytes).toHaveBeenCalledWith('work-1', 'upload-1', 'person-1');
    });

    it('opens the files of the conversation the run answers', async () => {
        const files = await reader.filesOf(reply);

        expect(listConversationUploads).toHaveBeenCalledWith('person-1', 'message-1');
        expect(listInputUploads).not.toHaveBeenCalled();
        expect(files).toHaveLength(1);
        expect(files[0]).toMatchObject({ id: 'message-1/1', filename: 'contract.pdf', addedAt });
        expect(files[0]).not.toHaveProperty('storagePath');
        await expect(files[0].readText()).resolves.toBe('We agree');
        expect(getObject).toHaveBeenCalledWith('person-1/abc.pdf');
    });

    it('stops at a stored file that is larger than its record says', async () => {
        getObject.mockResolvedValue({ buffer: Buffer.alloc(101) });
        const [file] = await reader.filesOf(reply);

        await expect(file.readText()).rejects.toThrow();
    });

    it('has no files for a run without a Task and without a conversation', async () => {
        const files = await reader.filesOf({ agentId: 'agent-1', userId: 'person-1' });

        expect(files).toEqual([]);
        expect(listInputUploads).not.toHaveBeenCalled();
        expect(listConversationUploads).not.toHaveBeenCalled();
    });

    it('passes on each refusal: the Task or the conversation is hidden, the Work may not be viewed', async () => {
        getUploadBytes.mockRejectedValue(new ForbiddenException());
        const [file] = await reader.filesOf(taskRun);
        await expect(file.readText()).rejects.toBeInstanceOf(ForbiddenException);

        listInputUploads.mockRejectedValue(new NotFoundException());
        await expect(reader.filesOf(taskRun)).rejects.toBeInstanceOf(NotFoundException);

        listConversationUploads.mockRejectedValue(new NotFoundException());
        await expect(reader.filesOf(reply)).rejects.toBeInstanceOf(NotFoundException);
    });
});
