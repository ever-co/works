'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { BACKUP_EXCLUSIONS, type BackupDomainReport } from '@ever-works/contracts';
import { formatBytes } from '@/components/common/composer/attachments';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import type { BackupManifestSummary, WorkspaceBackup } from '@/lib/api/workspace-backup.types';
import { cn } from '@/lib/utils/cn';
import { EverHostLink } from './EverHostLink';
import { backupFileName } from './workspace-backup.shared';

const BACKUP_FORMAT_DOCS_URL = 'https://docs.ever.works/features/workspace-backup';

const CELL = 'py-1.5 pe-2 last:pe-0 sm:pe-3 text-start align-top';

function statusClass(status: BackupDomainReport['status']): string {
    if (status === 'failed') return 'text-danger';
    if (status === 'partial') return 'text-warning';
    return 'text-text-secondary dark:text-text-secondary-dark';
}

function SectionRow({ section }: { section: BackupDomainReport }) {
    const t = useTranslations('dashboard.settings.data.backup');
    const format = useFormatter();
    const dateText = useDateTimeText();
    const trims = (section.trims ?? []).filter((trim) => trim.omittedRecords > 0);

    return (
        <tr className="border-t border-border/40 dark:border-border-dark/40">
            <th scope="row" className={cn(CELL, 'font-normal text-text dark:text-text-dark')}>
                {t(`domain.${section.key}`)}
                {trims.map((trim) => (
                    <span
                        key={`${trim.field} ${trim.cutoff} ${trim.omittedRecords}`}
                        className="block ps-3 text-[11px] text-text-muted dark:text-text-muted-dark"
                    >
                        {t('coverage.trimNote', {
                            date: dateText(trim.cutoff, SHORT_DATE),
                            count: trim.omittedRecords,
                        })}
                    </span>
                ))}
            </th>
            <td className={cn(CELL, 'tabular-nums')}>{format.number(section.records)}</td>
            <td className={cn(CELL, statusClass(section.status))}>
                {t(`coverage.status.${section.status}`)}
            </td>
            <td className={CELL}>{t(`coverage.restorable.${section.restorability}`)}</td>
        </tr>
    );
}

function SectionTable({ sections }: { sections: readonly BackupDomainReport[] }) {
    const t = useTranslations('dashboard.settings.data.backup.coverage');
    return (
        <div className="overflow-x-auto">
            <table className="w-full text-xs text-text-secondary dark:text-text-secondary-dark">
                <thead className="text-[11px] text-text-muted dark:text-text-muted-dark">
                    <tr>
                        <th scope="col" className={cn(CELL, 'font-medium')}>
                            {t('columnSection')}
                        </th>
                        <th scope="col" className={cn(CELL, 'font-medium')}>
                            {t('columnRecords')}
                        </th>
                        <th scope="col" className={cn(CELL, 'font-medium')}>
                            {t('columnStatus')}
                        </th>
                        <th scope="col" className={cn(CELL, 'font-medium')}>
                            {t('columnRestorable')}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {sections.map((section) => (
                        <SectionRow key={section.key} section={section} />
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function FilesLine({ files }: { files: BackupManifestSummary['files'] }) {
    const t = useTranslations('dashboard.settings.data.backup.coverage');
    const locale = useLocale();
    return (
        <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
            {t('filesIncluded', { count: files.included, size: formatBytes(files.bytes, locale) })}
            {files.omitted > 0 && (
                <span className="block text-warning">
                    {t('filesOmitted', { count: files.omitted })}
                </span>
            )}
        </p>
    );
}

function NeverIncluded() {
    const t = useTranslations('dashboard.settings.data.backup.coverage');
    return (
        <div className="text-xs text-text-muted dark:text-text-muted-dark">
            <h3 className="font-medium text-text-secondary dark:text-text-secondary-dark">
                {t('neverIncluded')}
            </h3>
            <ul className="mt-1 list-disc space-y-0.5 ps-4 leading-relaxed">
                {BACKUP_EXCLUSIONS.map(({ code }) => (
                    <li key={code}>{t(`exclusion.${code}`)}</li>
                ))}
            </ul>
        </div>
    );
}

interface WorkspaceBackupCoverageDrawerProps {
    backup: WorkspaceBackup | null;
    onClose: () => void;
}

/** What a backup holds, what was trimmed or left out, and what is never in one. */
export function WorkspaceBackupCoverageDrawer({
    backup,
    onClose,
}: WorkspaceBackupCoverageDrawerProps) {
    const t = useTranslations('dashboard.settings.data.backup.coverage');
    const locale = useLocale();
    const summary = backup?.manifestSummary;
    if (!backup || !summary) return null;

    return (
        <Dialog open onOpenChange={onClose}>
            <DialogContent className="max-w-2xl p-5">
                <DialogClose onClose={onClose} />
                <DialogHeader className="pe-8">
                    <DialogTitle className="text-sm font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </DialogTitle>
                    <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark break-words">
                        {t('file', {
                            name: backupFileName(backup),
                            version: summary.formatVersion,
                            size: formatBytes(backup.sizeBytes ?? 0, locale),
                        })}
                    </p>
                </DialogHeader>
                <div className="space-y-4">
                    <SectionTable sections={summary.domains} />
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('restoreLater')}
                    </p>
                    <FilesLine files={summary.files} />
                    <NeverIncluded />
                    <EverHostLink href={BACKUP_FORMAT_DOCS_URL}>
                        <span className="text-xs">{t('formatReference')}</span>
                    </EverHostLink>
                </div>
            </DialogContent>
        </Dialog>
    );
}
