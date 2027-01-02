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

    describe('the Tasks above', () => {
        const upload = (id: string, filename: string) => ({
            attachmentId: `row-${id}`,
            uploadId: `upload-${id}`,
            workId: 'work-1',
            filename,
            mimeType: 'application/pdf',
            sizeBytes: 2048,
            addedAt,
        });
        const place = { organizationId: 'org-1', workId: 'work-1' };
        let tasks: Record<string, object>;
        let uploads: Record<string, object[]>;

        beforeEach(() => {
            tasks = {
                'task-1': { id: 'task-1', parentTaskId: 'task-0', ...place },
                'task-0': { id: 'task-0', ...place },
            };
            uploads = { 'task-0': [upload('list', 'price list.pdf')] };
            getOne.mockImplementation(async (_userId: string, id: string) => {
                if (!tasks[id]) throw new NotFoundException();
                return tasks[id];
            });
            listInputUploads.mockImplementation(
                async (_userId: string, id: string) => uploads[id] ?? [],
            );
        });

        const namesOf = async () => {
            const files = await reader.filesOf(taskRun);
            return files.map((file) => file.filename);
        };

        it('gives a part Task the files of the Task above', async () => {
            const [above] = await reader.standingFilesOf(taskRun);
            const files = await reader.filesOf(taskRun);

            expect(above.place).toBe('taskAbove');
            expect(files).toHaveLength(1);
            expect(files[0]).toMatchObject({ id: 'row-list', filename: 'price list.pdf' });
            await expect(files[0].readText()).resolves.toBe('Basic 10');
        });

        it('lists a file that is on both Tasks once, its own files first', async () => {
            uploads['task-1'] = [upload('logo', 'logo.pdf'), upload('list', 'price list.pdf')];
            uploads['task-0'].push(upload('terms', 'terms.pdf'));

            await expect(namesOf()).resolves.toEqual(['logo.pdf', 'price list.pdf', 'terms.pdf']);
        });

        it('goes three Tasks up and stops there', async () => {
            for (const level of [0, 1, 2, 3]) {
                const id = level === 0 ? 'task-0' : `above-${level}`;
                tasks[id] = { id, parentTaskId: `above-${level + 1}`, ...place };
                uploads[id] = [upload(id, `${id}.pdf`)];
            }

            await expect(namesOf()).resolves.toEqual(['task-0.pdf', 'above-1.pdf', 'above-2.pdf']);
        });

        it('ends on a Task that is its own Task above', async () => {
            tasks['task-0'] = { id: 'task-0', parentTaskId: 'task-0', ...place };

            await expect(namesOf()).resolves.toEqual(['price list.pdf']);
        });

        it('reads nothing of a Task of somebody else or of another Organization', async () => {
            tasks['task-0'] = { id: 'task-0', ...place, organizationId: 'org-2' };
            await expect(namesOf()).resolves.toEqual([]);

            delete tasks['task-0'];
            await expect(namesOf()).resolves.toEqual([]);
        });

        it('keeps them out of a run on an App Work', async () => {
            uploads['task-1'] = [upload('logo', 'logo.pdf')];

            const files = await reader.filesOf({ ...taskRun, isAppWorkRun: true });

            expect(files.map((file) => file.filename)).toEqual(['logo.pdf']);
        });
    });

    describe('the Mission and the Idea of the Agent', () => {
        const placedRun = {
            agentId: 'agent-1',
            userId: 'person-1',
            workId: null,
            agentMissionId: 'mission-2',
            agentIdeaId: null,
        };

        it('gives their files to a run of the Agent without a Task', async () => {
            ofPlaces.mockResolvedValue([{ place: 'mission', files: [] }]);

            const [mission] = await reader.standingFilesOf(placedRun);

            const ids = { missionId: 'mission-2', ideaId: null, agentId: 'agent-1' };
            expect(ofPlaces).toHaveBeenCalledWith('person-1', ids);
            expect(mission.place).toBe('agentMission');
        });

        it('goes by the Task when that belongs to a Work, a Mission or an Idea', async () => {
            getOne.mockResolvedValue({ id: 'task-1', workId: 'work-1' });

            await reader.standingFilesOf({ ...placedRun, taskId: 'task-1' });

            expect(ofPlaces).toHaveBeenCalledWith('person-1', { agentId: 'agent-1' });
        });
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
