'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
    Archive,
    Building2,
    Download,
    ExternalLink,
    FileText,
    FolderClosed,
    FolderInput,
    Mail,
    MailOpen,
    MoreHorizontal,
    Pin,
    PinOff,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useKbValueLabel } from '@/components/kb/use-kb-value-label';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { ROUTES } from '@/lib/constants';
import { encodeAddressPath } from '@/lib/utils/address-part';
import { cn } from '@/lib/utils/cn';
import { formatFolderPath, type KbLibraryDocumentDto } from '@/lib/api/knowledge-library-types';
import { ReadStateBadge } from './ReadStateBadge';

export interface LibraryDocumentRowProps {
    document: KbLibraryDocumentDto;
    selected: boolean;
    onToggleSelect: (docId: string) => void;
    onFile: (document: KbLibraryDocumentDto) => void;
    onArchive: (document: KbLibraryDocumentDto) => void;
    onExport: (document: KbLibraryDocumentDto) => void;
    onTogglePin?: (document: KbLibraryDocumentDto) => void;
    onMarkRead?: (document: KbLibraryDocumentDto) => void;
    onMarkUnread?: (document: KbLibraryDocumentDto) => void;
    /** An action on this row is in flight. */
    busy?: boolean;
}

/** Workbench route of a Work document; organization documents have none. */
export function libraryDocumentHref(document: KbLibraryDocumentDto): string | null {
    return document.workId
        ? `${ROUTES.DASHBOARD_WORK_KB(document.workId)}/${encodeAddressPath(document.path)}`
        : null;
}

/**
 * One document on the shelf: selection box, title (linked to its workbench),
 * class, New or Updated badge, folder breadcrumb, Work, a one-line description
 * and when it last changed substantively. The Pin and File buttons and the
 * overflow menu (Open, Export as Markdown, Mark as read or unread, Pin,
 * Archive) sit at the end of the row; on a phone Pin is in the menu only.
 *
 * A member without edit access sees File and Archive disabled with the reason
 * as their tooltip — never hidden, so the shelf reads the same to everyone.
 * Pinning and read marks are personal, so they need no edit access.
 *
 * Keyboard, on the focused row: `p` pins or unpins, `r` marks as read,
 * Shift+R marks as unread, `f` files, `a` archives, Enter opens.
 */
export function LibraryDocumentRow({
    document,
    selected,
    onToggleSelect,
    onFile,
    onArchive,
    onExport,
    onTogglePin,
    onMarkRead,
    onMarkUnread,
    busy = false,
}: LibraryDocumentRowProps) {
    const t = useTranslations('dashboard.memoryPage.library');
    const valueLabel = useKbValueLabel();
    const dateTimeText = useDateTimeText();
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const href = libraryDocumentHref(document);
    const folder = formatFolderPath(document.folderPath) ?? t('unfiled');
    const changedAt = document.revisionAt ?? document.updatedAt;
    const changed = changedAt ? dateTimeText(changedAt, SHORT_DATE) : '';
    const fileBlocked = !document.canEdit;
    const archiveBlocked = !document.canEdit;
    const isPinned = document.pinnedAt !== null;
    const isRead = document.readState === 'read';
    const pinLabel = isPinned ? t('unpin') : t('pin');
    const onMark = isRead ? onMarkUnread : onMarkRead;

    useEffect(() => {
        if (!menuOpen) return;
        const onDown = (event: MouseEvent) => {
            if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
            setMenuOpen(false);
        };
        const onKey = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape') setMenuOpen(false);
        };
        globalThis.document.addEventListener('mousedown', onDown);
        globalThis.document.addEventListener('keydown', onKey);
        return () => {
            globalThis.document.removeEventListener('mousedown', onDown);
            globalThis.document.removeEventListener('keydown', onKey);
        };
    }, [menuOpen]);

    /** The keys that change only what this person sees. */
    const personalActionFor = (event: KeyboardEvent<HTMLDivElement>) => {
        const key = event.key.toLowerCase();
        if (key === 'p') return onTogglePin;
        // Only a document the person has read can be marked as unread: a new one
        // would otherwise claim that it changed since they last read it.
        const isMarkKey = key === 'r' && event.shiftKey === isRead;
        return isMarkKey ? onMark : undefined;
    };

    const onRowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey) return;
        const personalAction = personalActionFor(event);
        if (personalAction) {
            event.preventDefault();
            // A key held down would pin and unpin until the API refuses.
            if (!event.repeat) personalAction(document);
            return;
        }
        if (event.key === 'f' && !fileBlocked && !busy) {
            event.preventDefault();
            onFile(document);
        } else if (event.key === 'a' && !archiveBlocked && !busy) {
            event.preventDefault();
            onArchive(document);
        } else if (event.key === 'Enter' && href) {
            const link = event.currentTarget.querySelector<HTMLAnchorElement>('a[data-row-link]');
            link?.click();
        }
    };

    return (
        <div
            data-testid={`library-doc-${document.id}`}
            data-selected={selected ? 'true' : 'false'}
            tabIndex={0}
            onKeyDown={onRowKeyDown}
            className={cn(
                'group flex items-start gap-3 rounded-lg border p-3 transition-colors outline-none',
                'bg-card dark:bg-card-primary-dark border-card-border dark:border-white/9',
                'hover:border-border-secondary dark:hover:border-white/20',
                'focus-visible:ring-2 focus-visible:ring-primary/40',
                selected && 'border-primary/50 dark:border-primary/50',
            )}
        >
            <input
                type="checkbox"
                data-testid={`library-doc-select-${document.id}`}
                checked={selected}
                onChange={() => onToggleSelect(document.id)}
                aria-label={t('selectDocument', { title: document.title })}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
            />
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-secondary dark:bg-white/5">
                <FileText
                    className="h-4 w-4 text-text-muted dark:text-text-muted-dark"
                    strokeWidth={1.5}
                    aria-hidden="true"
                />
            </span>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                    {href ? (
                        <Link
                            dir="auto"
                            href={href}
                            data-row-link
                            data-testid={`library-doc-title-${document.id}`}
                            className="truncate text-sm font-medium text-text hover:underline dark:text-text-dark"
                        >
                            {document.title}
                        </Link>
                    ) : (
                        <span
                            dir="auto"
                            data-testid={`library-doc-title-${document.id}`}
                            className="truncate text-sm font-medium text-text dark:text-text-dark"
                        >
                            {document.title}
                        </span>
                    )}
                    <span className="inline-flex items-center rounded border border-card-border px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-text-muted dark:border-white/9 dark:text-text-muted-dark">
                        {valueLabel('type', document.class)}
                    </span>
                    <ReadStateBadge
                        state={document.readState}
                        testId={`library-doc-badge-${document.id}`}
                    />
                </div>
                {document.description ? (
                    <p
                        dir="auto"
                        className="mt-0.5 line-clamp-1 text-xs text-text-muted dark:text-text-muted-dark"
                    >
                        {document.description}
                    </p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-text-muted dark:text-text-muted-dark">
                    <span
                        data-testid={`library-doc-folder-${document.id}`}
                        className="inline-flex items-center gap-1"
                    >
                        <FolderClosed className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                        <span dir="auto" className="max-w-[14rem] truncate">
                            {folder}
                        </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                        <span dir="auto" className="max-w-[14rem] truncate">
                            {document.workName ?? t('orgScoped')}
                        </span>
                    </span>
                    {changed ? <span>{t('changedAt', { date: changed })}</span> : null}
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
                {onTogglePin ? (
                    <button
                        type="button"
                        data-testid={`library-doc-pin-${document.id}`}
                        aria-label={pinLabel}
                        title={pinLabel}
                        onClick={() => onTogglePin(document)}
                        className={cn(
                            'hidden h-8 w-8 items-center justify-center rounded-md sm:inline-flex',
                            'hover:bg-surface-secondary hover:text-text dark:hover:bg-white/5 dark:hover:text-text-dark',
                            isPinned
                                ? 'text-text dark:text-text-dark'
                                : 'text-text-muted dark:text-text-muted-dark',
                        )}
                    >
                        <Pin
                            className={cn('h-4 w-4', isPinned && 'fill-current')}
                            strokeWidth={1.5}
                            aria-hidden="true"
                        />
                    </button>
                ) : null}
                <button
                    type="button"
                    data-testid={`library-doc-file-${document.id}`}
                    aria-label={t('fileInto')}
                    aria-disabled={fileBlocked || busy}
                    title={fileBlocked ? t('noEditAccessFile') : t('fileInto')}
                    onClick={() => {
                        if (!fileBlocked && !busy) onFile(document);
                    }}
                    className={cn(
                        'inline-flex h-8 w-8 items-center justify-center rounded-md text-text-muted dark:text-text-muted-dark',
                        'hover:bg-surface-secondary hover:text-text dark:hover:bg-white/5 dark:hover:text-text-dark',
                        (fileBlocked || busy) && 'cursor-not-allowed opacity-50',
                    )}
                >
                    <FolderInput className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
                <div ref={menuRef} className="relative">
                    <button
                        type="button"
                        data-testid={`library-doc-menu-${document.id}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        aria-label={t('moreActions', { title: document.title })}
                        onClick={() => setMenuOpen((open) => !open)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-text-muted hover:bg-surface-secondary hover:text-text dark:text-text-muted-dark dark:hover:bg-white/5 dark:hover:text-text-dark"
                    >
                        <MoreHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    {menuOpen ? (
                        <div
                            role="menu"
                            data-testid={`library-doc-menu-panel-${document.id}`}
                            className="absolute end-0 top-9 z-20 min-w-[13rem] rounded-md border border-border bg-surface p-1 text-sm shadow-lg dark:border-border-dark dark:bg-surface-dark"
                        >
                            {href ? (
                                <Link
                                    href={href}
                                    role="menuitem"
                                    data-testid={`library-doc-open-${document.id}`}
                                    className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-text hover:bg-surface-hover dark:text-text-dark dark:hover:bg-surface-hover-dark"
                                >
                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                    {t('open')}
                                </Link>
                            ) : null}
                            <RowMenuItem
                                testId={`library-doc-export-${document.id}`}
                                icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                                label={t('exportMarkdown')}
                                disabled={busy}
                                onClick={() => {
                                    setMenuOpen(false);
                                    onExport(document);
                                }}
                            />
                            {onMark ? (
                                <RowMenuItem
                                    testId={`library-doc-mark-${document.id}`}
                                    icon={<MarkIcon isRead={isRead} />}
                                    label={isRead ? t('markUnread') : t('markRead')}
                                    onClick={() => {
                                        setMenuOpen(false);
                                        onMark(document);
                                    }}
                                />
                            ) : null}
                            {onTogglePin ? (
                                <RowMenuItem
                                    testId={`library-doc-menu-pin-${document.id}`}
                                    icon={<PinIcon isPinned={isPinned} />}
                                    label={pinLabel}
                                    onClick={() => {
                                        setMenuOpen(false);
                                        onTogglePin(document);
                                    }}
                                />
                            ) : null}
                            <RowMenuItem
                                testId={`library-doc-archive-${document.id}`}
                                icon={<Archive className="h-3.5 w-3.5" aria-hidden="true" />}
                                label={t('archive')}
                                disabled={archiveBlocked || busy}
                                disabledReason={
                                    archiveBlocked ? t('noEditAccessArchive') : undefined
                                }
                                onClick={() => {
                                    setMenuOpen(false);
                                    onArchive(document);
                                }}
                            />
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

/** What the read mark of a document turns into: unread when it is read. */
export function MarkIcon({ isRead }: { isRead: boolean }) {
    const Icon = isRead ? Mail : MailOpen;
    return <Icon className="h-3.5 w-3.5" aria-hidden="true" />;
}

/** What the pin of a document turns into: off when it is pinned. */
export function PinIcon({ isPinned }: { isPinned: boolean }) {
    const Icon = isPinned ? PinOff : Pin;
    return <Icon className="h-3.5 w-3.5" aria-hidden="true" />;
}

export function RowMenuItem({
    testId,
    icon,
    label,
    disabled,
    disabledReason,
    onClick,
}: {
    testId: string;
    icon: ReactNode;
    label: string;
    disabled?: boolean;
    disabledReason?: string;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            data-testid={testId}
            aria-disabled={disabled ? true : undefined}
            title={disabled ? disabledReason : undefined}
            onClick={() => {
                if (!disabled) onClick();
            }}
            className={cn(
                'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-start text-text dark:text-text-dark',
                'hover:bg-surface-hover dark:hover:bg-surface-hover-dark',
                disabled && 'cursor-not-allowed opacity-50',
            )}
        >
            {icon}
            <span className="flex-1">{label}</span>
        </button>
    );
}
