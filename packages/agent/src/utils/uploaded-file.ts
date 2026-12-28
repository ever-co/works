import type { UserUpload } from '../entities/user-upload.entity';
import { attachmentName } from './attachment-name';
import type { AttachedFile } from './attached-files';

/** A file of a person, with the place of its bytes. Never sent to a client. */
export interface UploadedFile extends AttachedFile {
    storagePath: string;
}

/** PostgreSQL answers a `bigint` as text. */
export function uploadSize(upload: Pick<UserUpload, 'fileSize'>): number | null {
    if (upload.fileSize == null) return null;
    return Number(upload.fileSize);
}

/** `sentName` is the name the file was attached under. */
export function uploadedFile(upload: UserUpload, sentName?: string | null): UploadedFile {
    return {
        filename: attachmentName(sentName, upload.originalFilename),
        mimeType: upload.mimeType ?? null,
        sizeBytes: uploadSize(upload),
        storagePath: upload.storagePath,
    };
}
