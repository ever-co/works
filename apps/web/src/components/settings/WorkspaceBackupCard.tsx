'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Archive, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DAY_AND_TIME, useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import type { WorkspaceBackup, WorkspaceBackupOverview } from '@/lib/api/workspace-backup.types';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { cn } from '@/lib/utils/cn';
import { percentText } from '@/lib/utils/number-text';
import { serializeWorkspaceScope } from '@/lib/workspace-scope';
import { useSpokenProgress } from './use-spoken-progress';
import { useWorkspaceBackup, type WorkspaceBackupControls } from './useWorkspaceBackup';
import { WorkspaceBackupArchive } from './WorkspaceBackupArchive';
import { WorkspaceBackupCoverageDrawer } from './WorkspaceBackupCoverageDrawer';
import { WorkspaceBackupDeleteDialog } from './WorkspaceBackupDeleteDialog';
import { WorkspaceBackupHistory } from './WorkspaceBackupHistory';
import { WorkspaceBackupProgress } from './WorkspaceBackupProgress';
import {
    arrangeBackups,
    backupDate,
    backupFailureKey,
    hasBackupFile,
    isKnownSection,
} from './workspace-backup.shared';

const HOUR_MS = 60 * 60_000;
const COUNTDOWN_STEP_MS = 30_000;

const NOTE = 'text-xs text-text-muted dark:text-text-muted-dark leading-relaxed';

interface DailyLimit {
    retryAt: string;
    limit: number;
}

function CardShell({ action, children }: { action?: ReactNode; children: ReactNode }) {
    const t = useTranslations('dashboard.settings.data.backup');
    return (
        <section
            data-testid="workspace-backup-card"
            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden"
        >
            <div className="p-5">
                <div className="flex items-start gap-3.5 mb-5">
                    <div className="w-8 h-8 rounded-lg bg-surface-secondary dark:bg-surface-secondary-dark border border-border/60 dark:border-border-dark/60 flex items-center justify-center shrink-0">
                        <Archive
                            aria-hidden="true"
                            className="w-3.5 h-3.5 text-text-secondary dark:text-text-secondary-dark"
                        />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-semibold text-text dark:text-text-dark leading-snug">
                            {t('title')}
                        </h2>
                        <p className={cn(NOTE, 'mt-0.5')}>{t('subtitle')}</p>
                    </div>
                    {action}
                </div>
                <div className="space-y-4 ps-11">{children}</div>
            </div>
        </section>
    );
}

function LoadingRows() {
    const t = useTranslations('dashboard.settings.data.backup');
    return (
        <div role="status" className="space-y-2">
            <span className="sr-only">{t('loading')}</span>
            <div className="h-3 w-4/5 animate-pulse rounded bg-surface-secondary dark:bg-surface-secondary-dark" />
            <div className="h-3 w-2/5 animate-pulse rounded bg-surface-secondary dark:bg-surface-secondary-dark" />
        </div>
    );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('dashboard.settings.data.backup');
    return (
        <div className="space-y-2">
            <p className="text-xs text-danger">{t('loadError')}</p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
                {t('tryAgainButton')}
            </Button>
        </div>
    );
}

function NotOwner() {
    const t = useTranslations('dashboard.settings.data.backup');
    const reasonId = useId();
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled aria-describedby={reasonId}>
                    {t('createButton')}
                </Button>
                <Button variant="secondary" size="sm" disabled aria-describedby={reasonId}>
                    {t('downloadButton')}
                </Button>
            </div>
            <p id={reasonId} className={NOTE}>
                {t('notOwner')}
            </p>
        </div>
    );
}

/** Why the last attempt left no file, with what to do next. */
function UnfinishedNote({ backup }: { backup: WorkspaceBackup }) {
    const t = useTranslations('dashboard.settings.data.backup');
    const dateText = useDateTimeText();
    const date = dateText(backupDate(backup));
    if (backup.status === 'cancelled') return <p className={NOTE}>{t('cancelled', { date })}</p>;
    return (
        <div className="text-xs leading-relaxed">
            <p className="text-text-muted dark:text-text-muted-dark">{date}</p>
            <p className="text-danger">{t(`failure.${backupFailureKey(backup.failureReason)}`)}</p>
        </div>
    );
}

/** The refusal of the daily limit, until the next backup is allowed. */
function useDailyLimit() {
    const [limit, setLimit] = useState<DailyLimit | null>(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!limit) return;
        const step = () => {
            setNow(Date.now());
            if (Date.parse(limit.retryAt) <= Date.now()) setLimit(null);
        };
        step();
        const timer = setInterval(step, COUNTDOWN_STEP_MS);
        return () => clearInterval(timer);
    }, [limit]);

    return { limit, now, setLimit };
}

function DailyLimitNote({ id, limit, now }: { id: string; limit: DailyLimit; now: number }) {
    const t = useTranslations('dashboard.settings.data.backup');
    const dateText = useDateTimeText();
    const relativeTime = useRelativeTimeText();
    const time = dateText(limit.retryAt, DAY_AND_TIME);
    const isWithinTheHour = Date.parse(limit.retryAt) - now < HOUR_MS;
    return (
        <p id={id} role="status" className={NOTE}>
            {isWithinTheHour
                ? t('rateLimitedSoon', {
                      limit: limit.limit,
                      time,
                      relativeTime: relativeTime(limit.retryAt, now),
                  })
                : t('rateLimited', { limit: limit.limit, time })}
        </p>
    );
}

interface CreateControlsProps {
    isRetry: boolean;
    onCreate: (includeFullHistory: boolean) => Promise<DailyLimit | null>;
}

function CreateControls({ isRetry, onCreate }: CreateControlsProps) {
    const t = useTranslations('dashboard.settings.data.backup');
    const [areOptionsOpen, setAreOptionsOpen] = useState(false);
    const [includeFullHistory, setIncludeFullHistory] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const { limit, now, setLimit } = useDailyLimit();
    const optionsId = useId();
    const limitId = useId();
    const createLabel = isRetry ? t('tryAgainButton') : t('createButton');

    const create = async () => {
        setIsCreating(true);
        setLimit(await onCreate(includeFullHistory));
        setIsCreating(false);
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    onClick={create}
                    loading={isCreating}
                    disabled={limit !== null}
                    aria-describedby={limit ? limitId : undefined}
                    className="h-8 px-3.5 text-xs font-medium"
                >
                    {isCreating ? t('creating') : createLabel}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={areOptionsOpen}
                    aria-controls={optionsId}
                    onClick={() => setAreOptionsOpen((isOpen) => !isOpen)}
                >
                    <ChevronDown
                        aria-hidden="true"
                        className={cn(
                            'w-3.5 h-3.5 transition-transform',
                            areOptionsOpen && 'rotate-180',
                        )}
                    />
                    {t('optionsToggle')}
                </Button>
            </div>
            {limit && <DailyLimitNote id={limitId} limit={limit} now={now} />}
            <div id={optionsId}>
                {areOptionsOpen && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border/60 dark:border-border-dark/60 p-3">
                        <input
                            type="checkbox"
                            checked={includeFullHistory}
                            onChange={(event) => setIncludeFullHistory(event.target.checked)}
                            className="mt-0.5 rounded border-border dark:border-border-dark"
                        />
                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                            {t('includeFullHistory')}
                            <span className={cn(NOTE, 'block mt-0.5')}>
                                {t('includeFullHistoryHelp')}
                            </span>
                        </span>
                    </label>
                )}
            </div>
        </div>
    );
}

function useSpokenState(running: WorkspaceBackup | null, finished: WorkspaceBackup | null): string {
    const t = useTranslations('dashboard.settings.data.backup');
    const locale = useLocale();

    const textOf = (): string => {
        if (running) {
            const section = running.currentDomain;
            if (!isKnownSection(section)) return t('runningHeadline');
            return t('progressAnnouncement', {
                percent: percentText(running.progressPercent, locale),
                section: t(`domain.${section}`),
            });
        }
        if (!finished) return '';
        if (hasBackupFile(finished)) return t('readyAnnouncement');
        if (finished.status === 'failed') return t('failedAnnouncement');
        return '';
    };

    const subject = running?.id ?? finished?.status ?? '';
    return useSpokenProgress(textOf(), subject);
}

interface BackupsProps {
    overview: WorkspaceBackupOverview;
    controls: WorkspaceBackupControls;
}

function Backups({ overview, controls }: BackupsProps) {
    const t = useTranslations('dashboard.settings.data.backup');
    const [coverageOf, setCoverageOf] = useState<WorkspaceBackup | null>(null);
    const [toDelete, setToDelete] = useState<WorkspaceBackup | null>(null);
    const [isCancelling, setIsCancelling] = useState(false);
    const progressRef = useRef<HTMLDivElement>(null);
    const wasStartedHere = useRef(false);

    const { running, unfinished, latestFile, earlier } = arrangeBackups(
        overview.backup,
        overview.history,
    );
    const { retentionDays, domainCount } = overview.limits;
    const hasNone = overview.backup === null && overview.history.length === 0;
    const cutAfter = overview.hasOlderHistory ? overview.history.length : null;
    const spoken = useSpokenState(running, controls.finished);

    const runningId = running?.id ?? null;
    useEffect(() => {
        if (runningId === null || !wasStartedHere.current) return;
        wasStartedHere.current = false;
        progressRef.current?.focus();
    }, [runningId]);

    const create = async (includeFullHistory: boolean): Promise<DailyLimit | null> => {
        wasStartedHere.current = true;
        const result = await controls.create(includeFullHistory);
        if (!result.ok) {
            wasStartedHere.current = false;
            toast.error(t('errors.createFailed'));
            return null;
        }
        const outcome = result.data;
        if (outcome.kind === 'adopted') toast.info(t('alreadyRunning'));
        if (outcome.kind === 'rate_limited') wasStartedHere.current = false;
        if (outcome.kind !== 'rate_limited') return null;
        return { retryAt: outcome.retryAt, limit: outcome.limit };
    };

    const cancel = async (id: string) => {
        setIsCancelling(true);
        const result = await controls.cancel(id);
        setIsCancelling(false);
        const hadEnded = !result.ok && result.code === 'backup_already_finished';
        if (!result.ok && !hadEnded) toast.error(t('errors.cancelFailed'));
    };

    const download = async (id: string) => {
        const result = await controls.download(id);
        if (result.ok) return;
        const isGone = result.code === 'backup_archive_gone';
        toast.error(isGone ? t('errors.fileGone') : t('errors.downloadFailed'));
    };

    const cancelButton = running && (
        <Button
            variant="secondary"
            size="sm"
            loading={isCancelling}
            onClick={() => void cancel(running.id)}
        >
            {t('cancelButton')}
        </Button>
    );

    return (
        <CardShell action={cancelButton}>
            <p role="status" className="sr-only">
                {spoken}
            </p>
            {hasNone && (
                <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('emptyState')}
                </p>
            )}
            {running && <WorkspaceBackupProgress backup={running} regionRef={progressRef} />}
            {unfinished && <UnfinishedNote backup={unfinished} />}
            {latestFile && (
                <WorkspaceBackupArchive
                    backup={latestFile}
                    onDownload={download}
                    onShowCoverage={setCoverageOf}
                    onDelete={setToDelete}
                />
            )}
            {!running && (
                <CreateControls isRetry={unfinished?.status === 'failed'} onCreate={create} />
            )}
            <div className={NOTE}>
                <p>{t('retentionNotice', { total: domainCount, days: retentionDays })}</p>
                {!latestFile && <p>{t('encryptionNotice')}</p>}
            </div>
            <WorkspaceBackupHistory
                backups={earlier}
                cutAfter={cutAfter}
                onDownload={download}
                onShowCoverage={setCoverageOf}
            />
            <WorkspaceBackupCoverageDrawer
                backup={coverageOf}
                onClose={() => setCoverageOf(null)}
            />
            <WorkspaceBackupDeleteDialog
                open={toDelete !== null}
                onClose={() => setToDelete(null)}
                onDelete={() => controls.deleteFile(toDelete?.id ?? '')}
            />
        </CardShell>
    );
}

function BackupCard() {
    const t = useTranslations('dashboard.settings.data.backup');
    const controls = useWorkspaceBackup();
    const { overview, loadFailed, reload } = controls;

    if (!overview) {
        return (
            <CardShell>
                {loadFailed ? <LoadError onRetry={() => void reload()} /> : <LoadingRows />}
            </CardShell>
        );
    }
    if (!overview.available) {
        return (
            <CardShell>
                <p className={NOTE}>{t('unavailable')}</p>
            </CardShell>
        );
    }
    if (!overview.isOwner) {
        return (
            <CardShell>
                <NotOwner />
            </CardShell>
        );
    }
    return <Backups overview={overview} controls={controls} />;
}

/** Create, follow and download a dated copy of the workspace the page is in. */
export function WorkspaceBackupCard() {
    const scope = useWorkspaceScope();
    const workspace = scope ? serializeWorkspaceScope(scope) : 'personal';
    // One card per workspace: switching must not show the backups of the one before.
    return <BackupCard key={workspace} />;
}
