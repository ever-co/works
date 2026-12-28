import type { BackupManifestSummary } from '@ever-works/contracts';

export type { BackupDomainKey, BackupManifestSummary } from '@ever-works/contracts';

export type WorkspaceBackupStatus =
    | 'queued'
    | 'running'
    | 'ready'
    | 'ready_with_gaps'
    | 'failed'
    | 'cancelled'
    | 'expired'
    | 'deleted';

/** One attempt to back a workspace up, as the API describes it (`BackupDto`). */
export interface WorkspaceBackup {
    id: string;
    status: WorkspaceBackupStatus;
    failureReason: string | null;
    includeFullHistory: boolean;
    formatVersion: string;
    requestedAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    progressPercent: number;
    currentDomain: string | null;
    domainsCompleted: number;
    domainsTotal: number;
    sizeBytes: number | null;
    fileCount: number;
    omittedFileCount: number;
    expiresAt: string | null;
    artifactDeletedAt: string | null;
    /** What is inside. It outlives the file, so an expired backup can still be read about. */
    manifestSummary: BackupManifestSummary | null;
}

/** The limits this deployment runs with; the page never repeats the defaults. */
export interface WorkspaceBackupLimits {
    retentionDays: number;
    dailyAllowance: number;
    historyPageSize: number;
    domainCount: number;
}

export interface CurrentWorkspaceBackup {
    backup: WorkspaceBackup | null;
    available: boolean;
    isOwner: boolean;
    limits: WorkspaceBackupLimits;
}

export interface WorkspaceBackupPage {
    backups: WorkspaceBackup[];
    nextCursor: string | null;
    limits: WorkspaceBackupLimits;
}

/** What the Data page and the Danger Zone start from. */
export interface WorkspaceBackupOverview extends CurrentWorkspaceBackup {
    history: WorkspaceBackup[];
    hasOlderHistory: boolean;
}

export type CreateWorkspaceBackupOutcome =
    | { kind: 'started' | 'adopted'; backup: WorkspaceBackup }
    | { kind: 'rate_limited'; retryAt: string; limit: number }
    | { kind: 'unavailable' };

export interface WorkspaceBackupDownloadLink {
    url: string;
    expiresAt: string;
}
