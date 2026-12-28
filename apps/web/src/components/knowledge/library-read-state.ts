import type {
    KbLibraryDocumentDto,
    KbLibraryFolderNodeDto,
    KbLibraryTreeDto,
    KbReadMarkUndoEntryDto,
    KbReaderStateDto,
} from '@/lib/api/knowledge-library-types';
import type { LibrarySelection } from './LibraryFolderRail';

type RowChange = (row: KbLibraryDocumentDto) => KbLibraryDocumentDto;

/** The row with the read state and pin the API answered with. */
export function withReaderState(
    row: KbLibraryDocumentDto,
    state: KbReaderStateDto,
): KbLibraryDocumentDto {
    if (row.id !== state.documentId) return row;
    return {
        ...row,
        readState: state.readState,
        revision: state.revision,
        pinnedAt: state.pinnedAt,
    };
}

/** Every row of a folder mark, shown as read. */
export function markedRead(entries: KbReadMarkUndoEntryDto[]): RowChange {
    const marked = new Set(entries.map((entry) => entry.documentId));
    return (row) => (marked.has(row.id) ? { ...row, readState: 'read' } : row);
}

/** Every row of a folder mark, back to what it was. */
export function markUndone(entries: KbReadMarkUndoEntryDto[]): RowChange {
    const before = new Map(entries.map((entry) => [entry.documentId, entry.previousRevision]));
    return (row) => {
        const previousRevision = before.get(row.id);
        if (previousRevision === undefined) return row;
        return { ...row, readState: previousRevision === null ? 'new' : 'updated' };
    };
}

/** The pinned rows with `row` pinned (latest pin first) or taken out. */
export function withPin(
    pinned: KbLibraryDocumentDto[],
    row: KbLibraryDocumentDto,
): KbLibraryDocumentDto[] {
    const others = pinned.filter((other) => other.id !== row.id);
    if (!row.pinnedAt) return others;
    return [...others, row].sort(byLatestPin);
}

/**
 * The rows in the order the shelf shows them: the person's pins first, then
 * everything else. A pinned document also has its usual place in the pages,
 * so it is shown once, on top.
 */
export function pinnedFirst(
    pinned: KbLibraryDocumentDto[],
    documents: KbLibraryDocumentDto[],
): KbLibraryDocumentDto[] {
    const knownPins = new Set(pinned.map((row) => row.id));
    const morePins = documents.filter((row) => row.pinnedAt && !knownPins.has(row.id));
    const unpinned = documents.filter((row) => !row.pinnedAt && !knownPins.has(row.id));
    return [...[...pinned, ...morePins].sort(byLatestPin), ...unpinned];
}

/** Whether the shelf on screen holds anything unread. */
export function shelfHasUnread(
    tree: KbLibraryTreeDto | null,
    selection: LibrarySelection,
): boolean {
    if (!tree) return false;
    if (selection.kind === 'all') return tree.hasUnread;
    if (selection.kind === 'unfiled') return tree.unfiled.hasUnread;
    if (selection.kind === 'folder') {
        return findFolder(tree.folders, selection.id)?.hasUnread ?? false;
    }
    return false;
}

function findFolder(
    folders: KbLibraryFolderNodeDto[],
    folderId: string,
): KbLibraryFolderNodeDto | null {
    for (const folder of folders) {
        if (folder.id === folderId) return folder;
        const below = findFolder(folder.children, folderId);
        if (below) return below;
    }
    return null;
}

function byLatestPin(a: KbLibraryDocumentDto, b: KbLibraryDocumentDto): number {
    return Date.parse(b.pinnedAt ?? '') - Date.parse(a.pinnedAt ?? '');
}
