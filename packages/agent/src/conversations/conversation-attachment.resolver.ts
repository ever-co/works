import { Injectable, Logger } from '@nestjs/common';
import type { OwnershipScope } from '../database/ownership-scope';
import {
    UserUploadRepository,
    uploadServeUrl,
} from '../database/repositories/user-upload.repository';
import type { ConversationMessage } from '../entities/conversation-message.entity';
import type { UserUpload } from '../entities/user-upload.entity';
import type { AttachedFile } from '../utils/attached-files';
import { attachmentName } from '../utils/attachment-name';
import type { ConversationAttachmentRef, ConversationAttachmentView } from './conversation.types';

/** A file a person sent in a Conversation, with the place of its bytes. Never sent to a client. */
export interface ConversationUpload extends AttachedFile {
    /** The message and the position of the file in it. */
    id: string;
    sentAt: Date | null;
    storagePath: string;
}

/** The uploads of each author, by content hash. */
type UploadsByAuthor = Map<string, Map<string, UserUpload>>;

/** The fields of a message this resolver reads and fills in. */
export interface MessageWithAttachments {
    authorType?: string | null;
    authorId?: string | null;
    attachments?: ConversationAttachmentRef[] | null;
}

/**
 * Turns the upload references a person's message stores into attachments a
 * Conversation can show and reopen: the file's name, its type and the
 * owner-gated URL that opens it.
 *
 * A message stores the upload id and the name the file was sent under. The type
 * and the URL are resolved from the upload each time the message is read, never
 * copied onto the message, so a file that is no longer readable in the workspace
 * reads back with `null` details instead of a stale link. An older message has no
 * name of its own and shows the upload's. Uploads are looked up for the person who
 * attached them (the message's author) inside the request's scope, one query
 * per author.
 */
@Injectable()
export class ConversationAttachmentResolver {
    private readonly logger = new Logger(ConversationAttachmentResolver.name);

    constructor(private readonly uploads: UserUploadRepository) {}

    /**
     * `messages`, with the attachments of every person-authored message
     * described. Messages without attachments come back as the same objects;
     * the rest as copies. Reading a Conversation never fails because upload
     * details could not be read — those messages keep their bare references.
     */
    async describe<T extends MessageWithAttachments>(
        messages: readonly T[],
        scope?: OwnershipScope,
    ): Promise<T[]> {
        const wanted = uploadIdsByAuthor(messages);
        if (wanted.size === 0) return [...messages];

        let found: UploadsByAuthor;
        try {
            found = await this.findUploads(wanted, scope);
        } catch (err) {
            this.logger.warn(
                `Attachment details could not be read: ${err instanceof Error ? err.message : String(err)}`,
            );
            return [...messages];
        }

        return messages.map((message) => {
            const author = attachingAuthor(message);
            if (!author) return message;
            const uploads = found.get(author) ?? new Map<string, UserUpload>();
            const attachments = (message.attachments ?? []).map((ref): ConversationAttachmentView =>
                describeAttachment(author, ref, uploads.get(ref.uploadId.toLowerCase())),
            );
            return { ...message, attachments };
        });
    }

    /**
     * The files behind the attachments of `messages`, in the order of the messages. The same file
     * sent twice under one name is there once, and a file that can no longer be read is left out.
     */
    async uploadsOf(
        messages: readonly ConversationMessage[],
        scope?: OwnershipScope,
    ): Promise<ConversationUpload[]> {
        const found = await this.findUploads(uploadIdsByAuthor(messages), scope);
        const files = new Map<string, ConversationUpload>();
        for (const message of messages) {
            const author = attachingAuthor(message);
            if (!author) continue;
            for (const [index, ref] of (message.attachments ?? []).entries()) {
                const upload = found.get(author)?.get(ref.uploadId.toLowerCase());
                if (!upload) continue;
                const filename = attachmentName(ref.filename, upload.originalFilename);
                const sameFile = `${upload.id}:${filename}`;
                if (files.has(sameFile)) continue;
                files.set(sameFile, {
                    id: `${message.id}/${index + 1}`,
                    sentAt: message.createdAt ?? null,
                    filename,
                    mimeType: upload.mimeType ?? null,
                    sizeBytes: uploadSize(upload),
                    storagePath: upload.storagePath,
                });
            }
        }
        return [...files.values()];
    }

    private async findUploads(
        wanted: ReadonlyMap<string, ReadonlySet<string>>,
        scope?: OwnershipScope,
    ): Promise<UploadsByAuthor> {
        const found: UploadsByAuthor = new Map();
        await Promise.all(
            [...wanted.entries()].map(async ([author, ids]) => {
                const rows = await this.uploads.findOwnedBySha256s([...ids], author, scope);
                const bySha = new Map<string, UserUpload>();
                for (const row of rows) {
                    if (!bySha.has(row.sha256)) bySha.set(row.sha256, row);
                }
                found.set(author, bySha);
            }),
        );
        return found;
    }
}

function uploadIdsByAuthor(messages: readonly MessageWithAttachments[]): Map<string, Set<string>> {
    const byAuthor = new Map<string, Set<string>>();
    for (const message of messages) {
        const author = attachingAuthor(message);
        if (!author) continue;
        const ids = byAuthor.get(author) ?? new Set<string>();
        for (const ref of message.attachments ?? []) ids.add(ref.uploadId.toLowerCase());
        byAuthor.set(author, ids);
    }
    return byAuthor;
}

/** PostgreSQL answers a `bigint` as text. */
function uploadSize(upload: UserUpload): number | null {
    if (upload.fileSize == null) return null;
    return Number(upload.fileSize);
}

/** The person whose uploads a message's attachments are, when it has any. */
function attachingAuthor(message: MessageWithAttachments): string | null {
    if (message.authorType !== 'user' || !message.authorId) return null;
    return message.attachments && message.attachments.length > 0 ? message.authorId : null;
}

function describeAttachment(
    author: string,
    ref: ConversationAttachmentRef,
    upload: UserUpload | undefined,
): ConversationAttachmentView {
    if (!upload) {
        return {
            uploadId: ref.uploadId,
            filename: null,
            mimeType: null,
            sizeBytes: null,
            url: null,
        };
    }
    return {
        uploadId: ref.uploadId,
        filename: attachmentName(ref.filename, upload.originalFilename),
        mimeType: upload.mimeType ?? null,
        sizeBytes: uploadSize(upload),
        url: uploadServeUrl(author, upload),
    };
}
