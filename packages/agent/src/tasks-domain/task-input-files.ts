import type { TaskAttachmentRepository } from '../database/repositories/task-side.repositories';
import type { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import type { Task } from '../entities/task.entity';
import type { AttachedFile } from '../utils/attached-files';
import { attachmentName } from '../utils/attachment-name';

export interface TaskInputFileSources {
    attachments?: Pick<TaskAttachmentRepository, 'findByTaskId'>;
    uploads?: Pick<WorkKnowledgeUploadRepository, 'findByIds'>;
}

/**
 * The files a person gave a Task to work with, oldest first. The caller has checked who may read
 * the Task. Only uploads of the Task's own Work are described: a file from anywhere else stays in
 * the list without a name.
 */
export async function readTaskInputFiles(
    task: Pick<Task, 'id' | 'workId'>,
    sources: TaskInputFileSources,
): Promise<AttachedFile[]> {
    if (!task.workId || !sources.attachments || !sources.uploads) return [];

    const attachments = await sources.attachments.findByTaskId(task.id);
    const inputs = attachments
        .filter((attachment) => attachment.role !== 'result')
        .sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
    const uploadIds = inputs.map((attachment) => attachment.uploadId);
    const uploads = await sources.uploads.findByIds(task.workId, uploadIds);
    const uploadById = new Map(uploads.map((upload) => [upload.id, upload]));

    return inputs.map((attachment) => {
        const upload = uploadById.get(attachment.uploadId);
        if (!upload) return { filename: null, mimeType: null, sizeBytes: null };
        return {
            filename: attachmentName(attachment.filename, upload.originalFilename),
            mimeType: upload.mimeType,
            sizeBytes: Number(upload.fileSize),
        };
    });
}
