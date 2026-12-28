import { Injectable } from '@nestjs/common';
import {
    ATTACHED_FILE_MAX_BYTES,
    isOutsideOwnWork,
    PersonFilesService,
    readFileText,
    type AttachedFileReader,
    type AttachedFileRun,
    type OpenableFile,
    type PersonFilePlaceIds,
    type PlaceFiles,
} from '@ever-works/agent/agents';
import { ConversationMessageService } from '@ever-works/agent/conversations';
import {
    KnowledgeBaseBufferExtractorService,
    KnowledgeBaseService,
} from '@ever-works/agent/services';
import {
    TaskChatService,
    TasksService,
    type TaskInputUpload,
} from '@ever-works/agent/tasks-domain';
import type { UploadedFile } from '@ever-works/agent/utils';
import { readObjectWithin } from '../uploads/read-object-within';
import { UploadsService } from '../uploads/uploads.service';

/** The files the `getAttachedFile` tool of a run may open. */
@Injectable()
export class AttachedFileReaderService implements AttachedFileReader {
    constructor(
        private readonly tasks: TasksService,
        private readonly knowledgeBase: KnowledgeBaseService,
        private readonly extractor: KnowledgeBaseBufferExtractorService,
        private readonly conversations: ConversationMessageService,
        private readonly uploads: UploadsService,
        private readonly personFiles: PersonFilesService,
        private readonly taskChat: TaskChatService,
    ) {}

    async filesOf(run: AttachedFileRun): Promise<OpenableFile[]> {
        const [ofTask, ofTaskChat, ofConversation, standing] = await Promise.all([
            this.filesOfTask(run),
            this.filesOfTaskChat(run),
            this.filesOfConversation(run),
            this.standingFilesOf(run),
        ]);
        const ofPlaces = standing.flatMap(({ files }) => files);
        return [...ofTask, ...ofTaskChat, ...ofConversation, ...ofPlaces];
    }

    async standingFilesOf(run: AttachedFileRun): Promise<PlaceFiles[]> {
        // Such a run reads the code of others, which must not get at more than the Task's own files.
        if (run.isAppWorkRun) return [];
        const ids: PersonFilePlaceIds = await this.placesOfTask(run);
        if (!isOutsideOwnWork(run)) ids.agentId = run.agentId;
        const places = await this.personFiles.ofPlaces(run.userId, ids);
        return places.map(({ place, files }) => ({
            place,
            files: files.map(({ id, addedAt, ...file }) => this.fileOfPerson(id, addedAt, file)),
        }));
    }

    private async placesOfTask({ taskId, userId }: AttachedFileRun): Promise<PersonFilePlaceIds> {
        if (!taskId) return {};
        const { missionId, ideaId } = await this.tasks.getOne(userId, taskId);
        return { missionId, ideaId };
    }

    private async filesOfTask({ taskId, userId }: AttachedFileRun): Promise<OpenableFile[]> {
        if (!taskId) return [];
        const uploads = await this.tasks.listInputUploads(userId, taskId);
        return uploads.map((upload) => this.fileOfWork(upload, userId));
    }

    private async filesOfTaskChat({ taskId, userId }: AttachedFileRun): Promise<OpenableFile[]> {
        if (!taskId) return [];
        const uploads = await this.taskChat.listChatUploads(userId, taskId);
        return uploads.map((upload) => this.fileOfWork(upload, userId));
    }

    private async filesOfConversation(run: AttachedFileRun): Promise<OpenableFile[]> {
        if (!run.conversationMessageId) return [];
        const uploads = await this.conversations.listConversationUploads(
            run.userId,
            run.conversationMessageId,
        );
        return uploads.map(({ id, sentAt, ...file }) => this.fileOfPerson(id, sentAt, file));
    }

    private fileOfWork(upload: TaskInputUpload, userId: string): OpenableFile {
        const { attachmentId, uploadId, workId, ...file } = upload;
        const readBytes = async () => {
            // Checks that the person may view the Work.
            const stored = await this.knowledgeBase.getUploadBytes(workId, uploadId, userId);
            return stored.buffer;
        };
        return this.openable(attachmentId, file, readBytes);
    }

    private fileOfPerson(id: string, addedAt: Date | null, upload: UploadedFile): OpenableFile {
        const { storagePath, ...file } = upload;
        const readBytes = async () => {
            const storage = await this.uploads.getBackend();
            return readObjectWithin(storage, storagePath, ATTACHED_FILE_MAX_BYTES);
        };
        return this.openable(id, { ...file, addedAt }, readBytes);
    }

    private openable(
        id: string,
        file: Omit<OpenableFile, 'id' | 'readText'>,
        readBytes: () => Promise<Buffer>,
    ): OpenableFile {
        return { ...file, id, readText: () => readFileText(this.extractor, file, readBytes) };
    }
}
