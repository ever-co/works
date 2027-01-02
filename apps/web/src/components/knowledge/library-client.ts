import { KB_LIBRARY_READ_UNDO_BATCH_MAX } from '@ever-works/contracts';
import { browserApiFetch } from '@/lib/api/browser-api';
import {
    KNOWLEDGE_LIBRARY_BFF,
    type KbLibraryDocumentDto,
    type KbLibraryFileResultDto,
    type KbLibraryListDto,
    type KbLibraryListQuery,
    type KbLibraryTreeDto,
    type KbLibraryUnarchiveResultDto,
    type KbMarkFolderReadResultDto,
    type KbReadMarkUndoEntryDto,
    type KbReaderStateDto,
    type KbUndoFolderReadResultDto,
} from '@/lib/api/knowledge-library-types';
import { noteLibraryChange } from './reader-state-signal';

/**
 * Knowledge library — browser transport for the Library view and the
 * workbench shelf controls.
 *
 * Every call goes through `browserApiFetch`, never a bare `fetch`: the BFF
 * routes are workspace-scoped and answer 400 without the per-tab selector,
 * and a request that lost it would read another scope's shelf.
 */

/** A failed library request, carrying the API's status and error `code`. */
export class LibraryRequestError extends Error {
    constructor(
        readonly status: number,
        readonly code: string | null,
        message: string,
    ) {
        super(message);
        this.name = 'LibraryRequestError';
    }
}

/** A shared folder as the folder routes return it. */
export interface SharedFolderRow {
    id: string;
    name: string;
    path: string;
    parentId: string | null;
}

async function toRequestError(res: Response): Promise<LibraryRequestError> {
    let code: string | null = null;
    let message = `HTTP ${res.status}`;
    try {
        const body = (await res.json()) as { code?: unknown; message?: unknown } | null;
        if (typeof body?.code === 'string') code = body.code;
        if (typeof body?.message === 'string') message = body.message;
        else if (Array.isArray(body?.message)) message = body.message.join(', ');
    } catch {
        // Non-JSON error body — keep the status-only message.
    }
    return new LibraryRequestError(res.status, code, message);
}

/** A write that moves documents or folders: a library opened later loads itself again. */
async function requestShelfChange<T>(url: string, init: RequestInit): Promise<T> {
    const answer = await requestJson<T>(url, init);
    noteLibraryChange();
    return answer;
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await browserApiFetch(url, { cache: 'no-store', ...init, headers });
    if (!res.ok) throw await toRequestError(res);
    return (await res.json()) as T;
}

const ENCODED_FILENAME = /filename\*=(?:[A-Za-z0-9._-]+'[^']*')?(?:"([^"]+)"|([^;\s]+))/i;
const PLAIN_FILENAME = /filename=(?:[A-Za-z0-9._-]+'[^']*')?(?:"([^"]+)"|([^;\s]+))/i;

/**
 * `attachment; filename="voice.md"` → `voice.md`, stripped of path characters.
 *
 * An RFC 5987 `filename*` carries `<charset>'<language>'<percent-encoded>`,
 * and the language half is optional — `UTF-8''caf%C3%A9.md` and
 * `UTF-8'en'caf%C3%A9.md` both have to yield `café.md`. It wins over a plain
 * `filename` next to it, which has `_` where the name is not ASCII.
 */
export function filenameFromDisposition(disposition: string | null, fallback: string): string {
    const header = disposition ?? '';
    const match = ENCODED_FILENAME.exec(header) ?? PLAIN_FILENAME.exec(header);
    const raw = match?.[1] ?? match?.[2];
    let name = fallback;
    if (raw) {
        try {
            name = decodeURIComponent(raw);
        } catch {
            name = raw;
        }
    }
    // Strip path separators and control characters from a header-supplied name.
    return name.replace(/[/\\?\x00-\x1f]/g, '_').slice(0, 255) || fallback;
}

/** Hand a fetched file to the browser's save dialog through a transient object URL. */
async function saveResponse(res: Response, fallbackName: string): Promise<void> {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filenameFromDisposition(
            res.headers.get('content-disposition'),
            fallbackName,
        );
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    } finally {
        // Let the browser start the download before revoking the blob URL.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}

/** What one archive holds: the documents picked, or a shared folder with its subfolders. */
export interface LibraryArchiveRequest {
    documentIds?: string[];
    folderId?: string;
}

export const knowledgeLibraryClient = {
    list(query: KbLibraryListQuery, signal?: AbortSignal): Promise<KbLibraryListDto> {
        return requestJson<KbLibraryListDto>(KNOWLEDGE_LIBRARY_BFF.library(query), { signal });
    },

    tree(signal?: AbortSignal): Promise<KbLibraryTreeDto> {
        return requestJson<KbLibraryTreeDto>(KNOWLEDGE_LIBRARY_BFF.tree, { signal });
    },

    getDocument(docId: string, signal?: AbortSignal): Promise<KbLibraryDocumentDto> {
        return requestJson<KbLibraryDocumentDto>(KNOWLEDGE_LIBRARY_BFF.document(docId), {
            signal,
        });
    },

    file(documentIds: string[], folderId: string | null): Promise<KbLibraryFileResultDto> {
        return requestShelfChange<KbLibraryFileResultDto>(KNOWLEDGE_LIBRARY_BFF.file, {
            method: 'PATCH',
            body: JSON.stringify({ documentIds, folderId }),
        });
    },

    archive(docId: string): Promise<KbLibraryDocumentDto> {
        return requestShelfChange<KbLibraryDocumentDto>(KNOWLEDGE_LIBRARY_BFF.archive(docId), {
            method: 'POST',
        });
    },

    unarchive(docId: string): Promise<KbLibraryUnarchiveResultDto> {
        return requestShelfChange<KbLibraryUnarchiveResultDto>(
            KNOWLEDGE_LIBRARY_BFF.unarchive(docId),
            {
                method: 'POST',
            },
        );
    },

    /** Mark the document read for yourself, at the revision you saw. */
    markRead(docId: string, revision?: number): Promise<KbReaderStateDto> {
        return requestJson<KbReaderStateDto>(KNOWLEDGE_LIBRARY_BFF.markRead(docId), {
            method: 'POST',
            body: JSON.stringify({ revision }),
        });
    },

    markUnread(docId: string): Promise<KbReaderStateDto> {
        return requestJson<KbReaderStateDto>(KNOWLEDGE_LIBRARY_BFF.markUnread(docId), {
            method: 'POST',
        });
    },

    pin(docId: string): Promise<KbReaderStateDto> {
        return requestJson<KbReaderStateDto>(KNOWLEDGE_LIBRARY_BFF.pin(docId), { method: 'POST' });
    },

    unpin(docId: string): Promise<KbReaderStateDto> {
        return requestJson<KbReaderStateDto>(KNOWLEDGE_LIBRARY_BFF.pin(docId), {
            method: 'DELETE',
        });
    },

    /** A folder id, `unfiled`, or `null` for the whole library. */
    markFolderRead(folderId: string | null): Promise<KbMarkFolderReadResultDto> {
        return requestJson<KbMarkFolderReadResultDto>(KNOWLEDGE_LIBRARY_BFF.markFolderRead, {
            method: 'POST',
            body: JSON.stringify(folderId ? { folderId } : {}),
        });
    },

    /** Take a folder mark back, in as many calls as the API's batch limit asks for. */
    async undoFolderRead(entries: KbReadMarkUndoEntryDto[]): Promise<void> {
        for (let start = 0; start < entries.length; start += KB_LIBRARY_READ_UNDO_BATCH_MAX) {
            const batch = entries.slice(start, start + KB_LIBRARY_READ_UNDO_BATCH_MAX);
            await requestJson<KbUndoFolderReadResultDto>(KNOWLEDGE_LIBRARY_BFF.undoFolderRead, {
                method: 'POST',
                body: JSON.stringify({ entries: batch }),
            });
        }
    },

    createFolder(name: string, parentId: string | null): Promise<SharedFolderRow> {
        const body: Record<string, string> = { name, scope: 'organization' };
        if (parentId) body.parentId = parentId;
        return requestShelfChange<SharedFolderRow>(KNOWLEDGE_LIBRARY_BFF.createSharedFolder, {
            method: 'POST',
            body: JSON.stringify(body),
        });
    },

    renameFolder(folderId: string, name: string): Promise<SharedFolderRow> {
        return requestShelfChange<SharedFolderRow>(KNOWLEDGE_LIBRARY_BFF.sharedFolder(folderId), {
            method: 'PATCH',
            body: JSON.stringify({ name }),
        });
    },

    deleteFolder(folderId: string): Promise<{ deletedFolders: number; unfiledDocuments: number }> {
        return requestShelfChange(KNOWLEDGE_LIBRARY_BFF.sharedFolder(folderId), {
            method: 'DELETE',
        });
    },

    /**
     * Download one document as `<slug>.md`. Fetched (so the scope header
     * travels and a failure can be reported) and handed to the browser's
     * save dialog through a transient object URL.
     */
    async exportMarkdown(docId: string, fallbackName = 'document.md'): Promise<void> {
        const res = await browserApiFetch(KNOWLEDGE_LIBRARY_BFF.exportMarkdown(docId), {
            cache: 'no-store',
        });
        if (!res.ok) throw await toRequestError(res);
        await saveResponse(res, fallbackName);
    },

    /** Download several documents, or a folder, as one `.zip`. */
    async exportArchive(request: LibraryArchiveRequest): Promise<{ missingCount: number }> {
        const res = await browserApiFetch(KNOWLEDGE_LIBRARY_BFF.exportArchive, {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request),
        });
        if (!res.ok) throw await toRequestError(res);
        await saveResponse(res, 'knowledge-documents.zip');
        const missingCount = Number(res.headers.get('x-export-missing') ?? 0);
        return { missingCount };
    },
};

/** Text key for an archive the API refused. */
export type DownloadErrorKey =
    | 'downloadTooMany'
    | 'downloadTooLarge'
    | 'downloadFolderEmpty'
    | 'downloadNothing'
    | 'downloadTooOften'
    | 'downloadFailed';

const DOWNLOAD_ERROR_KEYS: ReadonlyMap<string | null, DownloadErrorKey> = new Map([
    ['ExportTooManyDocuments', 'downloadTooMany'],
    ['ExportTooLarge', 'downloadTooLarge'],
    ['ExportEmptyFolder', 'downloadFolderEmpty'],
    ['ExportNothingReadable', 'downloadNothing'],
]);

export function downloadErrorKey(error: unknown): DownloadErrorKey {
    if (!(error instanceof LibraryRequestError)) return 'downloadFailed';
    if (error.status === 429) return 'downloadTooOften';
    return DOWNLOAD_ERROR_KEYS.get(error.code) ?? 'downloadFailed';
}

/** Text key for a pin or an unpin the API refused. */
export function pinErrorKey(error: unknown): 'pinLimit' | 'pinFailed' {
    const isAtLimit = error instanceof LibraryRequestError && error.code === 'PinLimitReached';
    return isAtLimit ? 'pinLimit' : 'pinFailed';
}

/** i18n leaf (under `dashboard.memoryPage.library`) for a failed folder write. */
export type FolderErrorKey =
    | 'folderDepthLimit'
    | 'folderNameDuplicate'
    | 'folderNameLength'
    | 'folderCycleRejected'
    | 'folderLimitReached'
    | 'noManageFolders'
    | 'folderFailed';

export function folderErrorKey(error: unknown): FolderErrorKey {
    if (!(error instanceof LibraryRequestError)) return 'folderFailed';
    switch (error.code) {
        case 'FolderDepthLimit':
            return 'folderDepthLimit';
        case 'FolderNameDuplicate':
            return 'folderNameDuplicate';
        case 'FolderCycle':
            return 'folderCycleRejected';
        case 'FolderLimitReached':
            return 'folderLimitReached';
        default:
            break;
    }
    if (error.status === 409) return 'folderNameDuplicate';
    if (error.status === 403) return 'noManageFolders';
    if (error.status === 400 && /name/i.test(error.message)) return 'folderNameLength';
    return 'folderFailed';
}
