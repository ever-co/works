'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatBytes } from '@/components/common/composer/attachments';
import { Button } from '@/components/ui/button';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import type { WorkspaceBackup } from '@/lib/api/workspace-backup.types';
import { useSectionsText } from './WorkspaceBackupArchive';
import { backupDate, backupFailureKey, hasBackupFile } from './workspace-backup.shared';

const ROWS_AT_FIRST = 3;

const ROW_STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

function useOutcomeText() {
    const t = useTranslations('dashboard.settings.data.backup');
    const dateText = useDateTimeText();
    return (backup: WorkspaceBackup): string => {
        const goneAt = backup.artifactDeletedAt ?? backup.expiresAt;
        switch (backup.status) {
            case 'expired':
                return t('expiredRow', { date: dateText(goneAt, SHORT_DATE) });
            case 'deleted':
                return t('deletedRow', { date: dateText(goneAt, SHORT_DATE) });
            case 'cancelled':
                return t('cancelledRow');
            case 'failed':
                return t('failedRow', {
                    reason: t(`failureShort.${backupFailureKey(backup.failureReason)}`),
                });
            default:
                return '';
        }
    };
}

function RowFacts({ backup }: { backup: WorkspaceBackup }) {
    const locale = useLocale();
    const dateText = useDateTimeText();
    const sectionsText = useSectionsText();
    const size = backup.sizeBytes === null ? null : formatBytes(backup.sizeBytes, locale);
    return (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="text-text dark:text-text-dark">{dateText(backupDate(backup))}</span>
            {size && <span>{size}</span>}
            <span>{sectionsText(backup)}</span>
        </span>
    );
}

interface WorkspaceBackupHistoryProps {
    backups: readonly WorkspaceBackup[];
    /** How many backups were read, when there are older ones that were not. */
    cutAfter: number | null;
    onDownload: (id: string) => Promise<void>;
    onShowCoverage: (backup: WorkspaceBackup) => void;
}

/** Earlier backups. A row stays after its file is gone: the backup was still taken that day. */
export function WorkspaceBackupHistory({
    backups,
    cutAfter,
    onDownload,
    onShowCoverage,
}: WorkspaceBackupHistoryProps) {
    const t = useTranslations('dashboard.settings.data.backup');
    const outcomeText = useOutcomeText();
    const [isExpanded, setIsExpanded] = useState(false);
    const listRef = useRef<HTMLUListElement>(null);
    if (backups.length === 0) return null;

    const shown = isExpanded ? backups : backups.slice(0, ROWS_AT_FIRST);
    const hasMore = shown.length < backups.length;

    const moveBetweenRows = (event: KeyboardEvent) => {
        const step = ROW_STEPS[event.key];
        if (step === undefined) return;
        const rows = [
            ...(listRef.current?.querySelectorAll<HTMLElement>('[data-backup-row]') ?? []),
        ];
        const index = rows.indexOf(document.activeElement as HTMLElement);
        if (index === -1) return;
        event.preventDefault();
        rows[index + step]?.focus();
    };

    return (
        <div className="space-y-1">
            <h3 className="text-xs font-medium text-text dark:text-text-dark">
                {t('earlierBackupsHeading')}
            </h3>
            <ul
                ref={listRef}
                onKeyDown={moveBetweenRows}
                className="divide-y divide-border/40 dark:divide-border-dark/40 text-xs text-text-secondary dark:text-text-secondary-dark"
            >
                {shown.map((backup) => (
                    <li
                        key={backup.id}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                    >
                        {backup.manifestSummary ? (
                            <button
                                type="button"
                                data-backup-row
                                title={t('coverageLink')}
                                onClick={() => onShowCoverage(backup)}
                                className="min-w-0 cursor-pointer rounded text-start hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            >
                                <RowFacts backup={backup} />
                            </button>
                        ) : (
                            <RowFacts backup={backup} />
                        )}
                        {hasBackupFile(backup) ? (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void onDownload(backup.id)}
                            >
                                {t('downloadButton')}
                            </Button>
                        ) : (
                            <span className="text-text-muted dark:text-text-muted-dark">
                                {outcomeText(backup)}
                            </span>
                        )}
                    </li>
                ))}
            </ul>
            {hasMore && (
                <Button variant="ghost" size="sm" onClick={() => setIsExpanded(true)}>
                    {t('showAllHistory', { count: backups.length })}
                </Button>
            )}
            {cutAfter !== null && (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('onlyNewestShown', { count: cutAfter })}
                </p>
            )}
        </div>
    );
}
