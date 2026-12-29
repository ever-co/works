'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Archive, Download, FolderClosed, FolderInput, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { KB_LIBRARY_PINS_MAX_PER_USER, type KbDocumentDto } from '@ever-works/contracts';
import { useRouter } from '@/i18n/navigation';
import { archiveKbDocumentAction, unarchiveKbDocumentAction } from '@/app/actions/works/kb-review';
import { formatFolderPath, type KbReaderStateDto } from '@/lib/api/knowledge-library-types';
import { cn } from '@/lib/utils/cn';
import { DocumentFilePicker } from './DocumentFilePicker';
import { MarkIcon, PinIcon } from './LibraryDocumentRow';
import { ReadStateBadge } from './ReadStateBadge';
import { knowledgeLibraryClient, pinErrorKey } from './library-client';
import { noteLibraryChange, noteReaderStateChange } from './reader-state-signal';
import { shelfBlockReason, type ShelfBlockKey } from './shelf-block-reason';
import { useLibraryDocument } from './use-library-document';
import { useReadDwell, type ReadDwellVersion } from './use-read-dwell';

export interface DocumentShelfControlsProps {
    workId: string;
    document: KbDocumentDto;
}

/**
 * The library's curation controls on the per-Work workbench header: the
 * folder breadcrumb, File, Archive / Restore and Export as Markdown — so a
 * document can be shelved without leaving the Work.
 *
 * Archive and Restore go through the Work's own endpoints, so they work for
 * every Work. Filing and export belong to an Organization's library: in the
 * personal workspace (or for a document the library cannot read) those two
 * stay visible but disabled, with the reason as their tooltip. A member
 * without edit access sees File / Archive / Restore disabled the same way —
 * never hidden.
 *
 * Once the library knows the document, the person's own Pin, read mark and
 * badge follow at the end of the row, and two seconds on the page mark the
 * version they see as read.
 */
export function DocumentShelfControls({ workId, document }: DocumentShelfControlsProps) {
    const t = useTranslations('dashboard.memoryPage.library');
    const router = useRouter();
    const { state, document: row, refresh, applyReaderState } = useLibraryDocument(document.id);
    const controlsRef = useRef<HTMLDivElement | null>(null);
    const [status, setStatus] = useState(document.status);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pending, setPending] = useState(false);

    useEffect(() => setStatus(document.status), [document.id, document.status]);

    const archived = status === 'archived';
    const reasonText = (key: ShelfBlockKey | null) => (key ? t(key) : null);
    const fileReason = reasonText(shelfBlockReason('file', state, row));
    const exportReason = reasonText(shelfBlockReason('export', state, row));
    const archiveReason = reasonText(
        shelfBlockReason(archived ? 'restore' : 'archive', state, row),
    );

    const archiveOrRestore = useCallback(async () => {
        if (pending || archiveReason) return;
        setPending(true);
        try {
            if (archived) {
                const result = await unarchiveKbDocumentAction({
                    workId,
                    docId: document.id,
                    path: document.path,
                });
                if (!result.success || !result.data) {
                    toast.error(t('restoreFailed'));
                    return;
                }
                setStatus(result.data.document.status);
                const next = await knowledgeLibraryClient
                    .getDocument(document.id)
                    .catch(() => null);
                let message = result.data.restoredToUnfiled
                    ? t('restoredToUnfiledToast', { title: document.title })
                    : t('restoredToast', {
                          title: document.title,
                          folder: formatFolderPath(next?.folderPath) ?? t('unfiled'),
                      });
                const isDraft = result.data.document.status === 'draft';
                if (isDraft) message = `${message} ${t('restoredAsDraft')}`;
                toast.success(message);
            } else {
                const result = await archiveKbDocumentAction({
                    workId,
                    docId: document.id,
                    path: document.path,
                });
                if (!result.success || !result.data) {
                    toast.error(t('archiveFailed'));
                    return;
                }
                setStatus(result.data.status);
                toast.success(t('archivedToast', { title: document.title }));
            }
            noteLibraryChange();
            await refresh();
            router.refresh();
        } catch {
            // The server action itself rejected (a dropped connection, a
            // redeploy): report the same failure the refused result does,
            // so the control never goes quiet.
            toast.error(archived ? t('restoreFailed') : t('archiveFailed'));
        } finally {
            setPending(false);
        }
    }, [
        archived,
        archiveReason,
        document.id,
        document.path,
        document.title,
        pending,
        refresh,
        router,
        t,
        workId,
    ]);

    const exportMarkdown = useCallback(async () => {
        if (exportReason || pending) return;
        setPending(true);
        try {
            await knowledgeLibraryClient.exportMarkdown(
                document.id,
                `${document.slug || 'document'}.md`,
            );
        } catch {
            toast.error(t('exportFailed'));
        } finally {
            setPending(false);
        }
    }, [document.id, document.slug, exportReason, pending, t]);

    const showReaderState = (next: KbReaderStateDto) => {
        applyReaderState(next);
        noteReaderStateChange();
    };

    const seenRevision = document.revision ?? row?.revision ?? 1;
    let versionOnScreen: ReadDwellVersion | null = null;
    if (row) {
        const isRead = row.readState === 'read' && row.revision >= seenRevision;
        versionOnScreen = { documentId: document.id, revision: seenRevision, isRead };
    }

    const markSeen = async () => {
        try {
            showReaderState(await knowledgeLibraryClient.markRead(document.id, seenRevision));
        } catch {
            // Nobody asked for this mark. The badge stays, and the next visit tries again.
        }
    };
    const settleReadMark = useReadDwell(controlsRef, versionOnScreen, () => void markSeen());

    const toggleRead = async () => {
        if (!row || pending) return;
        settleReadMark();
        setPending(true);
        try {
            const request =
                row.readState === 'read'
                    ? knowledgeLibraryClient.markUnread(document.id)
                    : knowledgeLibraryClient.markRead(document.id);
            showReaderState(await request);
        } catch {
            toast.error(t('markFailed'));
        } finally {
            setPending(false);
        }
    };

    const togglePin = async () => {
        if (!row || pending) return;
        setPending(true);
        try {
            const request = row.pinnedAt
                ? knowledgeLibraryClient.unpin(document.id)
                : knowledgeLibraryClient.pin(document.id);
            showReaderState(await request);
        } catch (error) {
            toast.error(t(pinErrorKey(error), { max: KB_LIBRARY_PINS_MAX_PER_USER }));
        } finally {
            setPending(false);
        }
    };

    const folderLabel =
        state === 'ready' && row ? (formatFolderPath(row.folderPath) ?? t('unfiled')) : null;

    return (
        <div
            ref={controlsRef}
            data-testid="kb-workbench-shelf-controls"
            data-library-state={state}
            className="flex flex-wrap items-center gap-1"
        >
            {folderLabel ? (
                <span
                    data-testid="kb-workbench-folder-breadcrumb"
                    title={t('breadcrumbLabel')}
                    className="inline-flex max-w-[16rem] items-center gap-1 rounded-full bg-card-hover px-2 py-0.5 text-[11px] text-text-muted dark:bg-card-primary-dark/40 dark:text-text-secondary-dark"
                >
                    <FolderClosed className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span dir="auto" className="truncate">
                        {folderLabel}
                    </span>
                </span>
            ) : null}
            <ShelfButton
                testId="kb-workbench-file-button"
                icon={<FolderInput className="h-3.5 w-3.5" aria-hidden="true" />}
                label={t('fileLabel')}
                reason={fileReason}
                busy={pending}
                onClick={() => setPickerOpen(true)}
            />
            <ShelfButton
                testId={archived ? 'kb-workbench-restore-button' : 'kb-workbench-archive-button'}
                icon={
                    archived ? (
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    )
                }
                label={archived ? t('restore') : t('archive')}
                reason={archiveReason}
                busy={pending}
                onClick={() => void archiveOrRestore()}
            />
            <ShelfButton
                testId="kb-workbench-export-button"
                icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                label={t('export')}
                reason={exportReason}
                busy={pending}
                onClick={() => void exportMarkdown()}
            />
            {row ? (
                <>
                    <ShelfButton
                        testId="kb-workbench-pin-button"
                        icon={<PinIcon isPinned={row.pinnedAt !== null} />}
                        label={row.pinnedAt ? t('unpin') : t('pin')}
                        reason={null}
                        busy={pending}
                        onClick={() => void togglePin()}
                    />
                    <ShelfButton
                        testId="kb-workbench-mark-button"
                        icon={<MarkIcon isRead={row.readState === 'read'} />}
                        label={row.readState === 'read' ? t('markUnread') : t('markRead')}
                        reason={null}
                        busy={pending}
                        onClick={() => void toggleRead()}
                    />
                    <ReadStateBadge state={row.readState} testId="kb-workbench-read-badge" />
                </>
            ) : null}
            {row && pickerOpen ? (
                <DocumentFilePicker
                    open={pickerOpen}
                    onOpenChange={setPickerOpen}
                    document={row}
                    onFiled={() => void refresh()}
                />
            ) : null}
        </div>
    );
}

function ShelfButton({
    testId,
    icon,
    label,
    reason,
    busy,
    onClick,
}: {
    testId: string;
    icon: ReactNode;
    label: string;
    reason: string | null;
    busy: boolean;
    onClick: () => void;
}) {
    const blocked = reason !== null || busy;
    return (
        <button
            type="button"
            data-testid={testId}
            aria-disabled={blocked}
            data-disabled-reason={reason ?? undefined}
            title={reason ?? label}
            onClick={() => {
                if (!blocked) onClick();
            }}
            className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]',
                'text-text-muted hover:bg-card-hover hover:text-text dark:text-text-secondary-dark dark:hover:bg-card-primary-dark/40 dark:hover:text-text-dark',
                blocked && 'cursor-not-allowed opacity-50',
            )}
        >
            {icon}
            <span>{label}</span>
        </button>
    );
}
