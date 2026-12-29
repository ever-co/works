'use client';

import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { KB_LIBRARY_PINS_MAX_PER_USER } from '@ever-works/contracts';
import type {
    KbLibraryDocumentDto,
    KbReadMarkUndoEntryDto,
} from '@/lib/api/knowledge-library-types';
import { knowledgeLibraryClient, pinErrorKey } from './library-client';
import { markUndone, markedRead, withPin, withReaderState } from './library-read-state';
import { noteReaderStateChange } from './reader-state-signal';

/** How long the Undo of a folder mark stays on screen. */
const UNDO_VISIBLE_MS = 10_000;

type SetRows = Dispatch<SetStateAction<KbLibraryDocumentDto[]>>;

export interface LibraryReaderActionsOptions {
    setDocuments: SetRows;
    setPinned: SetRows;
    /** Re-read the folder rail: its dots and the unread count. */
    reloadTree: () => Promise<void>;
}

export interface LibraryReaderActions {
    markRead: (row: KbLibraryDocumentDto) => Promise<void>;
    markUnread: (row: KbLibraryDocumentDto) => Promise<void>;
    togglePin: (row: KbLibraryDocumentDto) => Promise<void>;
    /** A folder id, `unfiled`, or `null` for the whole library. */
    markFolderRead: (folderId: string | null) => Promise<void>;
    isMarkingFolder: boolean;
}

/**
 * Marking and pinning from the shelf. A single row changes at once and goes
 * back to what it was, with a message, when the API refuses. A folder mark
 * waits for the answer, because only the API knows which documents it covers,
 * and offers Undo for ten seconds.
 */
export function useLibraryReaderActions({
    setDocuments,
    setPinned,
    reloadTree,
}: LibraryReaderActionsOptions): LibraryReaderActions {
    const t = useTranslations('dashboard.memoryPage.library');
    const [isMarkingFolder, setIsMarkingFolder] = useState(false);

    const changeRows = useCallback(
        (change: (row: KbLibraryDocumentDto) => KbLibraryDocumentDto) => {
            setDocuments((rows) => rows.map(change));
            setPinned((rows) => rows.map(change));
        },
        [setDocuments, setPinned],
    );

    const setRead = useCallback(
        async (row: KbLibraryDocumentDto, isRead: boolean) => {
            const show = (readState: KbLibraryDocumentDto['readState']) =>
                changeRows((other) => (other.id === row.id ? { ...other, readState } : other));
            show(isRead ? 'read' : 'updated');
            try {
                const request = isRead
                    ? knowledgeLibraryClient.markRead(row.id)
                    : knowledgeLibraryClient.markUnread(row.id);
                const state = await request;
                noteReaderStateChange();
                changeRows((other) => withReaderState(other, state));
            } catch {
                show(row.readState);
                toast.error(t('markFailed'));
                return;
            }
            await reloadTree();
        },
        [changeRows, reloadTree, t],
    );

    const togglePin = useCallback(
        async (row: KbLibraryDocumentDto) => {
            const show = (pinnedAt: string | null) => {
                setDocuments((rows) =>
                    rows.map((other) => (other.id === row.id ? { ...other, pinnedAt } : other)),
                );
                setPinned((rows) => {
                    const current = rows.find((other) => other.id === row.id) ?? row;
                    return withPin(rows, { ...current, pinnedAt });
                });
            };
            const wasPinned = row.pinnedAt !== null;
            show(wasPinned ? null : new Date().toISOString());
            try {
                const request = wasPinned
                    ? knowledgeLibraryClient.unpin(row.id)
                    : knowledgeLibraryClient.pin(row.id);
                const state = await request;
                noteReaderStateChange();
                show(state.pinnedAt);
            } catch (error) {
                show(row.pinnedAt);
                toast.error(t(pinErrorKey(error), { max: KB_LIBRARY_PINS_MAX_PER_USER }));
            }
        },
        [setDocuments, setPinned, t],
    );

    const markFolderRead = useCallback(
        async (folderId: string | null) => {
            const undo = async (entries: KbReadMarkUndoEntryDto[]) => {
                try {
                    await knowledgeLibraryClient.undoFolderRead(entries);
                    noteReaderStateChange();
                    changeRows(markUndone(entries));
                } catch {
                    toast.error(t('undoFailed'), {
                        action: { label: t('tryAgain'), onClick: () => void undo(entries) },
                    });
                }
                await reloadTree();
            };

            setIsMarkingFolder(true);
            try {
                const result = await knowledgeLibraryClient.markFolderRead(folderId);
                noteReaderStateChange();
                changeRows(markedRead(result.undo));
                if (result.marked === 0) {
                    toast.success(t('nothingUnread'));
                } else {
                    toast.success(t('folderReadToast', { count: result.marked }), {
                        duration: UNDO_VISIBLE_MS,
                        action: { label: t('undo'), onClick: () => void undo(result.undo) },
                    });
                }
                await reloadTree();
            } catch {
                toast.error(t('markFolderFailed'));
            } finally {
                setIsMarkingFolder(false);
            }
        },
        [changeRows, reloadTree, t],
    );

    const markRead = useCallback((row: KbLibraryDocumentDto) => setRead(row, true), [setRead]);
    const markUnread = useCallback((row: KbLibraryDocumentDto) => setRead(row, false), [setRead]);

    return { markRead, markUnread, togglePin, markFolderRead, isMarkingFolder };
}
