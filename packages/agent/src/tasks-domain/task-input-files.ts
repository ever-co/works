import type { TaskAttachmentRepository } from '../database/repositories/task-side.repositories';
import type { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import type { Task } from '../entities/task.entity';
import type { TaskAttachment } from '../entities/task-attachment.entity';
import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import type { AttachedFile } from '../utils/attached-files';
import { attachmentName } from '../utils/attachment-name';

export interface TaskInputFileSources {
    attachments?: Pick<TaskAttachmentRepository, 'findByTaskId'>;
    uploads?: Pick<WorkKnowledgeUploadRepository, 'findByIds'>;
}

/** A file of a Task that can be opened: `uploadId` is an upload of the Work `workId`. */
export interface TaskInputUpload extends AttachedFile {
    attachmentId: string;
    uploadId: string;
    workId: string;
    addedAt: Date;
}

interface TaskInput {
    attachment: TaskAttachment;
    upload: WorkKnowledgeUpload | undefined;
}

/** Oldest first. Only uploads of the Task's own Work are looked up. */
async function readTaskInputs(
    task: Pick<Task, 'id' | 'workId'>,
    sources: TaskInputFileSources,
): Promise<TaskInput[]> {
    if (!task.workId || !sources.attachments || !sources.uploads) return [];

    const attachments = await sources.attachments.findByTaskId(task.id);
    const inputs = attachments
        .filter((attachment) => attachment.role !== 'result')
        .sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
    const uploadIds = inputs.map((attachment) => attachment.uploadId);
    const uploads = await sources.uploads.findByIds(task.workId, uploadIds);
    const uploadById = new Map(uploads.map((upload) => [upload.id, upload]));

    return inputs.map((attachment) => ({
        attachment,
        upload: uploadById.get(attachment.uploadId),
    }));
}

/** What is shown of a file of a Work: `sentName`, or else the name the upload has. */
export function describeWorkUpload(
    sentName: string | null | undefined,
    upload: WorkKnowledgeUpload,
): AttachedFile {
    return {
        filename: attachmentName(sentName, upload.originalFilename),
        mimeType: upload.mimeType,
        sizeBytes: Number(upload.fileSize),
    };
}

function describeInput(attachment: TaskAttachment, upload: WorkKnowledgeUpload): AttachedFile {
    return describeWorkUpload(attachment.filename, upload);
}

/**
 * The files a person gave a Task to work with, oldest first. The caller has checked who may read
 * the Task. A file that is no upload of the Task's own Work stays in the list without a name.
 */
export async function readTaskInputFiles(
    task: Pick<Task, 'id' | 'workId'>,
    sources: TaskInputFileSources,
): Promise<AttachedFile[]> {
    const inputs = await readTaskInputs(task, sources);
    return inputs.map(({ attachment, upload }) => {
        if (!upload) return { filename: null, mimeType: null, sizeBytes: null };
        return describeInput(attachment, upload);
    });
}

/** The same files, those that can be opened only. The caller has checked who may read the Task. */
export async function readTaskInputUploads(
    task: Pick<Task, 'id' | 'workId'>,
    sources: TaskInputFileSources,
): Promise<TaskInputUpload[]> {
    const { workId } = task;
    if (!workId) return [];
    const inputs = await readTaskInputs(task, sources);
    return inputs.flatMap(({ attachment, upload }) => {
        if (!upload) return [];
        const file = describeInput(attachment, upload);
        return [
            {
                ...file,
                attachmentId: attachment.id,
                uploadId: upload.id,
                workId,
                addedAt: attachment.createdAt,
            },
        ];
    });
}
