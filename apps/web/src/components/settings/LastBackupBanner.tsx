'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { getWorkspaceBackupOverview } from '@/app/actions/workspace-backup';
import { formatBytes } from '@/components/common/composer/attachments';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import type { WorkspaceBackup, WorkspaceBackupOverview } from '@/lib/api/workspace-backup.types';
import { ROUTES } from '@/lib/constants';
import { useSectionsText } from './WorkspaceBackupArchive';
import { backupDate, hasBackupFile, lastTakenBackup } from './workspace-backup.shared';

type BannerState =
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'loaded'; overview: WorkspaceBackupOverview };

function useOverview(): BannerState {
    const [state, setState] = useState<BannerState>({ kind: 'loading' });
    useEffect(() => {
        let isCurrent = true;
        const load = async (): Promise<BannerState> => {
            try {
                const result = await getWorkspaceBackupOverview();
                if (result.success) return { kind: 'loaded', overview: result.data };
            } catch {
                // The web server did not answer: the same line as a refused read.
            }
            return { kind: 'failed' };
        };
        void load().then((loaded) => {
            if (isCurrent) setState(loaded);
        });
        return () => {
            isCurrent = false;
        };
    }, []);
    return state;
}

function LastBackupLine({ backup }: { backup: WorkspaceBackup }) {
    const t = useTranslations('dashboard.dangerZone.backupBanner');
    const locale = useLocale();
    const relativeTime = useRelativeTimeText();
    const sectionsText = useSectionsText();
    const facts = [
        t('lastBackup', { relativeTime: relativeTime(backupDate(backup)) }),
        formatBytes(backup.sizeBytes ?? 0, locale),
        sectionsText(backup),
    ];
    return (
        <>
            <p className="font-medium text-text dark:text-text-dark">
                {facts.filter(Boolean).join(' · ')}
            </p>
            {!hasBackupFile(backup) && <p>{t('fileGone')}</p>}
            <p>{t('takeOneFirst')}</p>
        </>
    );
}

function BannerShell({ children }: { children: ReactNode }) {
    const t = useTranslations('dashboard.dangerZone.backupBanner');
    return (
        <div
            data-testid="last-backup-banner"
            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5"
        >
            <div className="flex min-w-0 flex-1 basis-60 items-start gap-2.5">
                <Info aria-hidden="true" className="mt-0.5 w-3.5 h-3.5 shrink-0 text-info" />
                <div className="min-w-0 space-y-0.5 text-xs leading-relaxed text-text-muted dark:text-text-muted-dark">
                    {children}
                </div>
            </div>
            <Link
                href={ROUTES.DASHBOARD_SETTINGS_DATA}
                className="shrink-0 text-xs font-medium text-primary hover:text-primary-hover"
            >
                {t('action')}
            </Link>
        </div>
    );
}

/** When this workspace was last backed up, above the actions that cannot be undone. */
export function LastBackupBanner() {
    const t = useTranslations('dashboard.dangerZone.backupBanner');
    const state = useOverview();

    if (state.kind === 'loading') {
        return (
            <BannerShell>
                <p role="status">{t('loading')}</p>
            </BannerShell>
        );
    }
    if (state.kind === 'failed') {
        return (
            <BannerShell>
                <p>{t('loadError')}</p>
            </BannerShell>
        );
    }

    const { overview } = state;
    const canBackUp = overview.available && overview.isOwner;
    if (!canBackUp) return null;

    const last = lastTakenBackup(overview.history);
    if (last) {
        return (
            <BannerShell>
                <LastBackupLine backup={last} />
            </BannerShell>
        );
    }
    // Only failed attempts on the newest page: whether an older one worked is not known here.
    if (overview.hasOlderHistory) return null;
    return (
        <BannerShell>
            <p>{t('noBackup')}</p>
        </BannerShell>
    );
}
