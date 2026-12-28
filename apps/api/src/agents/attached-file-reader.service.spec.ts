jest.mock('@ever-works/agent/agents', () => ({
    ATTACHED_FILE_MAX_BYTES: 100,
    PersonFilesService: class PersonFilesService {},
    isOutsideOwnWork: jest.requireActual('../../../../packages/agent/src/agents/own-work-run')
        .isOutsideOwnWork,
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
jest.mock('@ever-works/agent/tasks-domain', () => ({
    TaskChatService: class TaskChatService {},
    TasksService: class TasksService {},
}));
jest.mock('../uploads/uploads.service', () => ({ UploadsService: class UploadsService {} }));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AttachedFileReaderService } from './attached-file-reader.service';

describe('AttachedFileReaderService', () => {
    const listInputUploads = jest.fn();
    const listChatUploads = jest.fn();
    const getUploadBytes = jest.fn();
    const listConversationUploads = jest.fn();
    const getObject = jest.fn();
    const getOne = jest.fn();
    const ofPlaces = jest.fn();
    const reader = new AttachedFileReaderService(
        { listInputUploads, getOne } as never,
        { getUploadBytes } as never,
        {} as never,
        { listConversationUploads } as never,
        { getBackend: async () => ({ getObject }) } as never,
        { ofPlaces } as never,
        { listChatUploads } as never,
    );
    const addedAt = new Date('2026-12-28T09:00:00Z');
    const run = { agentId: 'agent-1', userId: 'person-1', workId: 'work-1' };
    const taskRun = { ...run, taskId: 'task-1', taskWorkIds: ['work-1'] };
    const reply = { ...run, conversationMessageId: 'message-1' };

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
        getOne.mockReset().mockResolvedValue({ missionId: 'mission-1', ideaId: null });
        ofPlaces.mockReset().mockResolvedValue([]);
        listChatUploads.mockReset().mockResolvedValue([]);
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

    it('opens the files sent in the chat of the Task, as the person of the run', async () => {
        listInputUploads.mockResolvedValue([]);
        listChatUploads.mockResolvedValue([
            {
                attachmentId: 'message-7/1',
                uploadId: 'upload-7',
                workId: 'work-1',
                filename: 'screenshot.png',
                mimeType: 'image/png',
                sizeBytes: 90,
                addedAt,
            },
        ]);

        const files = await reader.filesOf(taskRun);

        expect(listChatUploads).toHaveBeenCalledWith('person-1', 'task-1');
        expect(files.map((file) => file.id)).toEqual(['message-7/1']);
        getUploadBytes.mockRejectedValue(new ForbiddenException());
        await expect(files[0].readText()).rejects.toBeInstanceOf(ForbiddenException);
        expect(getUploadBytes).toHaveBeenCalledWith('work-1', 'upload-7', 'person-1');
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
        const files = await reader.filesOf(run);

        expect(files).toEqual([]);
        expect(listInputUploads).not.toHaveBeenCalled();
        expect(listConversationUploads).not.toHaveBeenCalled();
    });

    it('opens the files of the Mission of the Task and those of the Agent', async () => {
        const study = {
            id: 'row-7',
            filename: 'market study.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 50,
            storagePath: 'person-1/study.pdf',
            addedAt,
        };
        ofPlaces.mockResolvedValue([
            { place: 'mission', files: [study] },
            { place: 'agent', files: [] },
        ]);

        const [mission, ofAgent] = await reader.standingFilesOf(taskRun);
        const all = await reader.filesOf(taskRun);

        const ids = { missionId: 'mission-1', ideaId: null, agentId: 'agent-1' };
        expect(getOne).toHaveBeenCalledWith('person-1', 'task-1');
        expect(ofPlaces).toHaveBeenCalledWith('person-1', ids);
        expect(mission.files[0]).toMatchObject({ id: 'row-7', addedAt });
        expect(mission.files[0]).not.toHaveProperty('storagePath');
        expect(ofAgent.files).toEqual([]);
        expect(all.map((file) => file.id)).toEqual(['row-1', 'row-7']);
        await expect(all[1].readText()).resolves.toBe('We agree');
        expect(getObject).toHaveBeenCalledWith('person-1/study.pdf');
    });

    it('keeps the files of the Agent out of a Task that is not part of its Work', async () => {
        await reader.standingFilesOf({ ...taskRun, taskWorkIds: ['work-2'] });

        expect(ofPlaces).toHaveBeenCalledWith('person-1', { missionId: 'mission-1', ideaId: null });
    });

    it('gives a run on an App Work the files of its Task only', async () => {
        const files = await reader.filesOf({ ...taskRun, isAppWorkRun: true });

        expect(files.map((file) => file.id)).toEqual(['row-1']);
        expect(ofPlaces).not.toHaveBeenCalled();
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
