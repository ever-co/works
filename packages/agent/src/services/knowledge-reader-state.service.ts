import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
    KB_LIBRARY_PINS_MAX_PER_USER,
    type KbReadMarkUndoEntryDto,
    type KbReadState,
    type KbReaderStateDto,
} from '@ever-works/contracts';
import { KnowledgeDocumentReaderState } from '../entities/knowledge-document-reader-state.entity';
import { WorkKnowledgeDocument } from '../entities/work-knowledge-document.entity';
import {
    KnowledgeDocumentReaderStateRepository,
    type ReaderStateScope,
    type UnreadDocumentRow,
} from '../database/repositories/knowledge-document-reader-state.repository';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';

/** What the library shows about unread documents, for one person. */
export interface UnreadRollup {
    /** Exact unread count over the whole library. */
    unreadCount: number;
    /** Folders holding an unread document directly; `null` = Unfiled. */
    unreadFolderIds: Set<string | null>;
}

/**
 * Knowledge library — one person's read state and pins.
 *
 * Personal bookkeeping only: every read and write is keyed by the person, no
 * write touches a document, records a domain event or leaves an activity
 * entry, and an agent that reads a document never comes through here.
 *
 * The caller (`KnowledgeLibraryService`) has already checked that the person
 * may see the documents it hands over.
 *
 * Unread rollups are computed on every call, with one grouped query. A cache
 * in this process would keep showing a dot the person just cleared whenever
 * another API instance answers the next request.
 */
@Injectable()
export class KnowledgeReaderStateService {
    constructor(
        private readonly readerStates: KnowledgeDocumentReaderStateRepository,
        private readonly documents: WorkKnowledgeDocumentRepository,
    ) {}

    /** The person's rows for these documents, by document id. */
    async statesFor(
        userId: string,
        documentIds: string[],
    ): Promise<Map<string, KnowledgeDocumentReaderState>> {
        return byDocumentId(await this.readerStates.findForUser(userId, documentIds));
    }

    /** {@link statesFor} plus everything the person pinned, in one query. */
    async statesWithPins(
        userId: string,
        documentIds: string[],
    ): Promise<Map<string, KnowledgeDocumentReaderState>> {
        return byDocumentId(await this.readerStates.findForUserWithPins(userId, documentIds));
    }

    async unreadRollup(userId: string, scope: ReaderStateScope): Promise<UnreadRollup> {
        const rows = await this.readerStates.rollupsForUser(userId, scope);
        const unreadFolderIds = new Set<string | null>();
        let unreadCount = 0;
        for (const row of rows) {
            unreadCount += row.unreadCount;
            if (row.hasUnread) unreadFolderIds.add(row.folderId);
        }
        return { unreadCount, unreadFolderIds };
    }

    /**
     * Mark the document read at the revision the person saw. A revision
     * written while they were reading stays unread: it is newer than the one
     * recorded here.
     */
    async markRead(
        userId: string,
        document: WorkKnowledgeDocument,
        seenRevision?: number,
    ): Promise<KbReaderStateDto> {
        const current = document.revision ?? 1;
        const revision = Math.min(seenRevision ?? current, current);
        const state = await this.readerStates.upsertRead(userId, document.id, revision);
        return toReaderStateDto(document, state);
    }

    /** Mark the document unread: it reads as UPDATED, never NEW. */
    async markUnread(userId: string, document: WorkKnowledgeDocument): Promise<KbReaderStateDto> {
        const state = await this.readerStates.markUnread(userId, document.id);
        return toReaderStateDto(document, state);
    }

    /**
     * Mark every unread document `isIncluded` accepts as read, and return what
     * each mark was before, so the person can take the whole action back.
     */
    async markManyRead(
        userId: string,
        scope: ReaderStateScope,
        isIncluded: (row: UnreadDocumentRow) => boolean,
    ): Promise<KbReadMarkUndoEntryDto[]> {
        const unread = (await this.readerStates.unreadForUser(userId, scope)).filter(isIncluded);
        await this.readerStates.bulkMarkRead(userId, unread);
        return unread.map((row) => ({
            documentId: row.documentId,
            markedRevision: row.revision,
            previousRevision: row.previousRevision,
        }));
    }

    /** Take a {@link markManyRead} back. Only the person's own rows can match. */
    async undoMarkManyRead(userId: string, entries: KbReadMarkUndoEntryDto[]): Promise<number> {
        return this.readerStates.restoreRead(userId, entries);
    }

    /**
     * Pin the document, at most {@link KB_LIBRARY_PINS_MAX_PER_USER} in one
     * library: pins on another organization's documents are out of sight here,
     * so the person could not make room by unpinning one.
     */
    async pin(
        userId: string,
        scope: ReaderStateScope,
        document: WorkKnowledgeDocument,
    ): Promise<KbReaderStateDto> {
        const pinnedIds = (await this.readerStates.findPins(userId)).map((row) => row.documentId);
        const isPinned = pinnedIds.includes(document.id);
        if (!isPinned && pinnedIds.length >= KB_LIBRARY_PINS_MAX_PER_USER) {
            const inThisLibrary = await this.documents.findInLibraryScope(scope, pinnedIds);
            if (inThisLibrary.length >= KB_LIBRARY_PINS_MAX_PER_USER) {
                throw new UnprocessableEntityException({
                    status: 'error',
                    code: 'PinLimitReached',
                    message: `You can pin up to ${KB_LIBRARY_PINS_MAX_PER_USER} documents. Unpin one first.`,
                });
            }
        }
        const state = await this.readerStates.upsertPin(userId, document.id);
        return toReaderStateDto(document, state);
    }

    /** Unpin the document; its read mark stays. */
    async unpin(userId: string, document: WorkKnowledgeDocument): Promise<KbReaderStateDto> {
        await this.readerStates.deletePin(userId, document.id);
        const [state] = await this.readerStates.findForUser(userId, [document.id]);
        return toReaderStateDto(document, state);
    }
}

/**
 * NEW until the person opened the document, UPDATED once it moved past the
 * revision they read. A row without `lastOpenedAt` is a pin on a document
 * never opened, so it is still NEW.
 */
export function readStateOf(
    revision: number | null | undefined,
    state: KnowledgeDocumentReaderState | undefined,
): KbReadState {
    if (!state?.lastOpenedAt) return 'new';
    return state.lastReadRevision < (revision ?? 1) ? 'updated' : 'read';
}

export function pinnedAtOf(state: KnowledgeDocumentReaderState | undefined): string | null {
    return state?.pinnedAt ? new Date(state.pinnedAt).toISOString() : null;
}

function toReaderStateDto(
    document: WorkKnowledgeDocument,
    state: KnowledgeDocumentReaderState | undefined,
): KbReaderStateDto {
    return {
        documentId: document.id,
        readState: readStateOf(document.revision, state),
        revision: document.revision ?? 1,
        pinnedAt: pinnedAtOf(state),
    };
}

function byDocumentId(
    rows: KnowledgeDocumentReaderState[],
): Map<string, KnowledgeDocumentReaderState> {
    return new Map(rows.map((row) => [row.documentId, row]));
}
