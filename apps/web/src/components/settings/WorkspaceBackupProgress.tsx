'use client';

import type { RefObject } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import type { WorkspaceBackup } from '@/lib/api/workspace-backup.types';
import { percentText } from '@/lib/utils/number-text';
import { isKnownSection } from './workspace-backup.shared';

interface WorkspaceBackupProgressProps {
    backup: WorkspaceBackup;
    /** Takes the focus after "Create backup", so the change is noticed without a mouse. */
    regionRef: RefObject<HTMLDivElement | null>;
}

export function WorkspaceBackupProgress({ backup, regionRef }: WorkspaceBackupProgressProps) {
    const t = useTranslations('dashboard.settings.data.backup');
    const locale = useLocale();
    const relativeTime = useRelativeTimeText();
    const percent = backup.progressPercent;
    const section = backup.currentDomain;
    const isWaiting = backup.status === 'queued';

    return (
        <div ref={regionRef} tabIndex={-1} className="space-y-2 focus:outline-none">
            <p className="text-xs font-medium text-text dark:text-text-dark">
                {isWaiting ? t('queuedHeadline') : t('runningHeadline')}
            </p>
            <div className="flex items-center gap-3">
                <div
                    role="progressbar"
                    aria-label={t('title')}
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-secondary dark:bg-surface-secondary-dark"
                >
                    <div className="h-full rounded-full bg-info" style={{ width: `${percent}%` }} />
                </div>
                <span className="text-xs tabular-nums text-text-secondary dark:text-text-secondary-dark">
                    {percentText(percent, locale)}
                </span>
            </div>
            {isKnownSection(section) && (
                <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('runningDetail', {
                        section: t(`domain.${section}`),
                        done: Math.min(backup.domainsCompleted + 1, backup.domainsTotal),
                        total: backup.domainsTotal,
                        relativeTime: relativeTime(backup.startedAt ?? backup.requestedAt),
                    })}
                </p>
            )}
            <p className="text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                {t('runningReassurance')}
            </p>
        </div>
    );
}
