import { Injectable } from '@nestjs/common';
import {
    ATTACHED_FILE_MAX_BYTES,
    readFileText,
    type AttachedFileReader,
    type AttachedFileRun,
    type OpenableFile,
} from '@ever-works/agent/agents';
import {
    ConversationMessageService,
    type ConversationUpload,
} from '@ever-works/agent/conversations';
import {
    KnowledgeBaseBufferExtractorService,
    KnowledgeBaseService,
} from '@ever-works/agent/services';
import { TasksService, type TaskInputUpload } from '@ever-works/agent/tasks-domain';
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
    ) {}

    async filesOf(run: AttachedFileRun): Promise<OpenableFile[]> {
        const [ofTask, ofConversation] = await Promise.all([
            this.filesOfTask(run),
            this.filesOfConversation(run),
        ]);
        return [...ofTask, ...ofConversation];
    }

    private async filesOfTask({ taskId, userId }: AttachedFileRun): Promise<OpenableFile[]> {
        if (!taskId) return [];
        const uploads = await this.tasks.listInputUploads(userId, taskId);
        return uploads.map((upload) => this.fileOfWork(upload, userId));
    }

    private async filesOfConversation(run: AttachedFileRun): Promise<OpenableFile[]> {
        if (!run.conversationMessageId) return [];
        const uploads = await this.conversations.listConversationUploads(
            run.userId,
            run.conversationMessageId,
        );
        return uploads.map((upload) => this.fileOfPerson(upload));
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

    private fileOfPerson({ id, sentAt, storagePath, ...file }: ConversationUpload): OpenableFile {
        const readBytes = async () => {
            const storage = await this.uploads.getBackend();
            return readObjectWithin(storage, storagePath, ATTACHED_FILE_MAX_BYTES);
        };
        return this.openable(id, { ...file, addedAt: sentAt }, readBytes);
    }

    private openable(
        id: string,
        file: Omit<OpenableFile, 'id' | 'readText'>,
        readBytes: () => Promise<Buffer>,
    ): OpenableFile {
        return { ...file, id, readText: () => readFileText(this.extractor, file, readBytes) };
    }
}
