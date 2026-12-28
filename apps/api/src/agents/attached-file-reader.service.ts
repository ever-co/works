import { Injectable } from '@nestjs/common';
import {
    readFileText,
    type AttachedFileReader,
    type AttachedFileRun,
    type OpenableFile,
} from '@ever-works/agent/agents';
import {
    KnowledgeBaseBufferExtractorService,
    KnowledgeBaseService,
} from '@ever-works/agent/services';
import { TasksService, type TaskInputUpload } from '@ever-works/agent/tasks-domain';

/** The files the `getAttachedFile` tool of a run may open. */
@Injectable()
export class AttachedFileReaderService implements AttachedFileReader {
    constructor(
        private readonly tasks: TasksService,
        private readonly knowledgeBase: KnowledgeBaseService,
        private readonly extractor: KnowledgeBaseBufferExtractorService,
    ) {}

    async filesOf(run: AttachedFileRun): Promise<OpenableFile[]> {
        return this.filesOfTask(run);
    }

    private async filesOfTask({ taskId, userId }: AttachedFileRun): Promise<OpenableFile[]> {
        if (!taskId) return [];
        const uploads = await this.tasks.listInputUploads(userId, taskId);
        return uploads.map((upload) => this.fileOfWork(upload, userId));
    }

    private fileOfWork(upload: TaskInputUpload, userId: string): OpenableFile {
        const { attachmentId, uploadId, workId, filename, mimeType, sizeBytes } = upload;
        const file = { id: attachmentId, filename, mimeType, sizeBytes };
        const readBytes = async () => {
            // Checks that the person may view the Work.
            const stored = await this.knowledgeBase.getUploadBytes(workId, uploadId, userId);
            return stored.buffer;
        };
        return { ...file, readText: () => readFileText(this.extractor, file, readBytes) };
    }
}
