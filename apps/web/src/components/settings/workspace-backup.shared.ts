import {
    BACKUP_DOMAIN_KEYS,
    buildBackupArchiveFilename,
    type BackupDomainKey,
    type BackupDomainReport,
} from '@ever-works/contracts';
import type { WorkspaceBackup } from '@/lib/api/workspace-backup.types';

/** A running backup is asked about this often at first, and less often once it takes long. */
const FAST_POLL_MS = 5_000;
const SLOW_POLL_MS = 15_000;
const FAST_POLL_FOR_MS = 5 * 60_000;

export function backupPollDelay(elapsedMs: number): number {
    return elapsedMs < FAST_POLL_FOR_MS ? FAST_POLL_MS : SLOW_POLL_MS;
}

export function isBackupActive(backup: WorkspaceBackup): boolean {
    return backup.status === 'queued' || backup.status === 'running';
}

/** The file is there to download. */
export function hasBackupFile(backup: WorkspaceBackup): boolean {
    return backup.status === 'ready' || backup.status === 'ready_with_gaps';
}

/** A file was written once, whether or not it is still kept. */
export function wasBackupTaken(backup: WorkspaceBackup): boolean {
    if (hasBackupFile(backup)) return true;
    return backup.status === 'expired' || backup.status === 'deleted';
}

function producedNothing(backup: WorkspaceBackup): boolean {
    return backup.status === 'failed' || backup.status === 'cancelled';
}

export interface ArrangedBackups {
    running: WorkspaceBackup | null;
    /** The latest attempt, when it produced nothing. */
    unfinished: WorkspaceBackup | null;
    /** The newest backup that can be downloaded. */
    latestFile: WorkspaceBackup | null;
    earlier: WorkspaceBackup[];
}

/** Sort the answers of the API into the places of the card. `current` is the fresher one. */
export function arrangeBackups(
    current: WorkspaceBackup | null,
    history: readonly WorkspaceBackup[],
): ArrangedBackups {
    const others = history.filter((backup) => backup.id !== current?.id);
    const all = current ? [current, ...others] : others;

    const newest = all[0] ?? null;
    const running = newest && isBackupActive(newest) ? newest : null;
    const unfinished = newest && producedNothing(newest) ? newest : null;
    const latestFile = all.find(hasBackupFile) ?? null;

    const shownAbove = new Set([running?.id, unfinished?.id, latestFile?.id]);
    const earlier = all.filter((backup) => !shownAbove.has(backup.id));
    return { running, unfinished, latestFile, earlier };
}

export function lastTakenBackup(history: readonly WorkspaceBackup[]): WorkspaceBackup | null {
    return history.find(wasBackupTaken) ?? null;
}

export function backupDate(backup: WorkspaceBackup): string {
    return backup.finishedAt ?? backup.requestedAt;
}

function isIncomplete(domain: BackupDomainReport): boolean {
    return domain.status === 'failed' || domain.status === 'partial';
}

export function incompleteSections(backup: WorkspaceBackup): BackupDomainReport[] {
    return backup.manifestSummary?.domains.filter(isIncomplete) ?? [];
}

export interface SectionCount {
    done: number;
    total: number;
}

/** How many sections came out whole. `null` when nothing was recorded about them. */
export function sectionCount(backup: WorkspaceBackup): SectionCount | null {
    const summary = backup.manifestSummary;
    if (!summary) return null;
    const total = summary.domains.length;
    return { done: total - incompleteSections(backup).length, total };
}

/** The sections a person fills with their own work; the others hold settings and history. */
const CONTENT_SECTIONS: ReadonlySet<BackupDomainKey> = new Set([
    'agents',
    'missions',
    'tasks',
    'works',
    'knowledge',
]);

export function isNearlyEmptyBackup(backup: WorkspaceBackup): boolean {
    const summary = backup.manifestSummary;
    if (!summary) return false;
    if (summary.files.included > 0) return false;
    const content = summary.domains.filter((domain) => CONTENT_SECTIONS.has(domain.key));
    return content.every((domain) => domain.records === 0 && !isIncomplete(domain));
}

/** The name the downloaded file has, built the way the API builds it. */
export function backupFileName(backup: WorkspaceBackup): string {
    return buildBackupArchiveFilename(
        backup.manifestSummary?.workspace.slug ?? 'workspace',
        backupDate(backup),
        backup.id.slice(0, 6),
    );
}

export function isKnownSection(key: string | null): key is BackupDomainKey {
    return BACKUP_DOMAIN_KEYS.includes(key as BackupDomainKey);
}

export type BackupFailureKey = 'stalled' | 'timeout' | 'tooLarge' | 'storage' | 'internal';

const FAILURE_KEYS: Readonly<Record<string, BackupFailureKey>> = {
    stalled: 'stalled',
    timeout: 'timeout',
    too_large: 'tooLarge',
    storage_unavailable: 'storage',
};

export function backupFailureKey(reason: string | null): BackupFailureKey {
    return FAILURE_KEYS[reason ?? ''] ?? 'internal';
}
