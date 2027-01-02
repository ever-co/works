import { BadRequestException } from '@nestjs/common';
import type { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import type { TaskChatAttachmentRef, TaskChatMessage } from '../entities/task-chat-message.entity';
import type { Task } from '../entities/task.entity';
import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import { attachmentName } from '../utils/attachment-name';
import { describeWorkUpload, type TaskInputUpload } from './task-input-files';

/**
 * A file of a chat message as a reader gets it. Everything but the upload id is missing when the
 * upload is not one of the Task's own Work: such a file is neither described nor opened.
 */
export interface TaskChatAttachmentView extends TaskChatAttachmentRef {
    mimeType?: string | null;
    sizeBytes?: number | null;
    /** Opens the file for everybody who may view the Work. */
    url?: string;
}

type WorkUploads = Pick<WorkKnowledgeUploadRepository, 'findByIds'>;
type UploadsById = ReadonlyMap<string, WorkKnowledgeUpload>;

interface MessageWithFiles {
    attachments?: TaskChatAttachmentRef[] | null;
}

function filesOf(message: MessageWithFiles): TaskChatAttachmentRef[] {
    return message.attachments ?? [];
}

/** The uploads the messages name, as far as they belong to the Work, in one query. */
async function uploadsOfWork(
    messages: readonly MessageWithFiles[],
    workId: string,
    uploads: WorkUploads,
): Promise<UploadsById> {
    const named = messages.flatMap((message) => filesOf(message));
    const ids = new Set(named.map((file) => file.uploadId.toLowerCase()));
    if (ids.size === 0) return new Map();
    const found = await uploads.findByIds(workId, [...ids]);
    return new Map(found.map((upload) => [upload.id, upload]));
}

/** Whether a message says something without a text of its own: it has a file with a name. */
export function hasNamedFile(files: readonly TaskChatAttachmentRef[] | null | undefined): boolean {
    if (!files) return false;
    return files.some((file) => Boolean(file.filename));
}

/** The text of a message, or the names of its files when it was sent without a text. */
export function textOrFileNames(message: Pick<TaskChatMessage, 'body'> & MessageWithFiles): string {
    if (message.body) return message.body;
    const names = filesOf(message).flatMap((file) => file.filename ?? []);
    return names.join(', ');
}

/**
 * The files of a new message, each under the name it was sent with. A file that is not one of the
 * Task's own Work is refused, so nobody can show or open a file of somebody else through a Task.
 */
export async function chatFilesToStore(
    sent: readonly TaskChatAttachmentRef[] | null | undefined,
    task: Pick<Task, 'workId'>,
    uploads: WorkUploads | undefined,
): Promise<TaskChatAttachmentRef[] | null> {
    if (!sent || sent.length === 0) return null;
    if (!task.workId || !uploads) return [...sent];

    const uploadById = await uploadsOfWork([{ attachments: [...sent] }], task.workId, uploads);
    return sent.map((file) => {
        const upload = uploadById.get(file.uploadId.toLowerCase());
        if (!upload) {
            throw new BadRequestException(
                `Upload ${file.uploadId} not found for this Task's Work.`,
            );
        }
        return {
            uploadId: upload.id,
            filename: attachmentName(file.filename, upload.originalFilename),
        };
    });
}

function describeFile(
    file: TaskChatAttachmentRef,
    upload: WorkKnowledgeUpload | undefined,
): TaskChatAttachmentView {
    if (!upload) return file;
    return {
        uploadId: file.uploadId,
        ...describeWorkUpload(file.filename, upload),
        url: `/api/works/${upload.workId}/kb/uploads/${upload.id}/download`,
    };
}

/** The messages with the name, type, size and address of their files. */
export async function describeChatFiles<T extends MessageWithFiles>(
    messages: readonly T[],
    task: Pick<Task, 'workId'>,
    uploads: WorkUploads | undefined,
): Promise<T[]> {
    const hasFiles = messages.some((message) => filesOf(message).length > 0);
    if (!hasFiles || !task.workId || !uploads) return [...messages];

    const uploadById = await uploadsOfWork(messages, task.workId, uploads);
    return messages.map((message) => {
        const files = filesOf(message);
        if (files.length === 0) return message;
        const attachments = files.map((file) =>
            describeFile(file, uploadById.get(file.uploadId.toLowerCase())),
        );
        return { ...message, attachments };
    });
}

/**
 * The files of the messages that can be opened, in the order of the messages. The same file sent
 * twice under one name is there once.
 */
export async function readChatUploads(
    messages: readonly Pick<TaskChatMessage, 'id' | 'attachments' | 'createdAt'>[],
    task: Pick<Task, 'workId'>,
    uploads: WorkUploads | undefined,
): Promise<TaskInputUpload[]> {
    const { workId } = task;
    if (!workId || !uploads) return [];

    const uploadById = await uploadsOfWork(messages, workId, uploads);
    const files = new Map<string, TaskInputUpload>();
    for (const message of messages) {
        for (const [index, sent] of filesOf(message).entries()) {
            const upload = uploadById.get(sent.uploadId.toLowerCase());
            if (!upload) continue;
            const file = describeWorkUpload(sent.filename, upload);
            const sameFile = `${upload.id}:${file.filename}`;
            if (files.has(sameFile)) continue;
            files.set(sameFile, {
                ...file,
                attachmentId: `${message.id}/${index + 1}`,
                uploadId: upload.id,
                workId,
                addedAt: message.createdAt,
            });
        }
    }
    return [...files.values()];
}
