'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Check, Download } from 'lucide-react';
import type { BackupDomainReport } from '@ever-works/contracts';
import { formatBytes } from '@/components/common/composer/attachments';
import { Button } from '@/components/ui/button';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import type { WorkspaceBackup } from '@/lib/api/workspace-backup.types';
import {
    backupDate,
    incompleteSections,
    isNearlyEmptyBackup,
    sectionCount,
} from './workspace-backup.shared';

export function useSectionsText() {
    const t = useTranslations('dashboard.settings.data.backup');
    return (backup: WorkspaceBackup): string => {
        const count = sectionCount(backup);
        if (!count) return '';
        if (count.done === count.total) return t('allSections', { total: count.total });
        return t('someSections', { done: count.done, total: count.total });
    };
}

function IncompleteSection({ section }: { section: BackupDomainReport }) {
    const t = useTranslations('dashboard.settings.data.backup');
    const name = t(`domain.${section.key}`);
    const code = section.error?.code ?? '-';
    if (section.status === 'failed') return <li>{t('sectionFailed', { section: name, code })}</li>;
    return <li>{t('sectionPartial', { section: name, code })}</li>;
}

function LeftOut({ backup }: { backup: WorkspaceBackup }) {
    const t = useTranslations('dashboard.settings.data.backup');
    return (
        <div className="space-y-1 text-xs text-text-secondary dark:text-text-secondary-dark leading-relaxed">
            <p className="font-medium text-warning">{t('partialHeadline')}</p>
            <ul className="list-disc space-y-0.5 ps-4">
                {incompleteSections(backup).map((section) => (
                    <IncompleteSection key={section.key} section={section} />
                ))}
                {backup.omittedFileCount > 0 && (
                    <li>{t('filesLeftOut', { count: backup.omittedFileCount })}</li>
                )}
            </ul>
            <p>{t('partialRest')}</p>
        </div>
    );
}

interface WorkspaceBackupArchiveProps {
    backup: WorkspaceBackup;
    onDownload: (id: string) => Promise<void>;
    onShowCoverage: (backup: WorkspaceBackup) => void;
    onDelete: (backup: WorkspaceBackup) => void;
}

/** The newest backup with a file: what it is, and everything that can be done with it. */
export function WorkspaceBackupArchive({
    backup,
    onDownload,
    onShowCoverage,
    onDelete,
}: WorkspaceBackupArchiveProps) {
    const t = useTranslations('dashboard.settings.data.backup');
    const locale = useLocale();
    const dateText = useDateTimeText();
    const sectionsText = useSectionsText();
    const [isStarting, setIsStarting] = useState(false);
    const hasGaps = backup.status === 'ready_with_gaps';
    const Icon = hasGaps ? AlertTriangle : Check;

    const download = async () => {
        setIsStarting(true);
        await onDownload(backup.id);
        setIsStarting(false);
    };

    return (
        <div
            data-testid="workspace-backup-latest"
            className="space-y-3 rounded-lg border border-border/60 dark:border-border-dark/60 p-3.5"
        >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-text dark:text-text-dark">
                    <Icon
                        aria-hidden="true"
                        className={
                            hasGaps ? 'w-3.5 h-3.5 text-warning' : 'w-3.5 h-3.5 text-success'
                        }
                    />
                    {dateText(backupDate(backup))}
                </span>
                <span className="text-text-secondary dark:text-text-secondary-dark">
                    {formatBytes(backup.sizeBytes ?? 0, locale)}
                </span>
                <span className="text-text-secondary dark:text-text-secondary-dark">
                    {sectionsText(backup)}
                </span>
            </div>
            {hasGaps && <LeftOut backup={backup} />}
            {isNearlyEmptyBackup(backup) && (
                <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('nearlyEmpty')}
                </p>
            )}
            <div className="text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                {backup.expiresAt && (
                    <p>{t('availableUntil', { date: dateText(backup.expiresAt, SHORT_DATE) })}</p>
                )}
                <p>{t('encryptionNotice')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    onClick={download}
                    loading={isStarting}
                    className="h-8 px-3.5 text-xs font-medium gap-1.5"
                >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('downloadButton')}
                </Button>
                {backup.manifestSummary && (
                    <Button variant="ghost" size="sm" onClick={() => onShowCoverage(backup)}>
                        {t('coverageLink')}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onDelete(backup)}
                    className="text-danger dark:text-danger"
                >
                    {t('deleteButton')}
                </Button>
            </div>
        </div>
    );
}
