import {
    BACKUP_DOMAINS,
    BACKUP_EXCLUSIONS,
    BACKUP_FORMAT_SENTINEL,
    type BackupManifestSummary,
} from '@ever-works/contracts';
import type { WorkspaceBackup, WorkspaceBackupOverview } from '@/lib/api/workspace-backup.types';

/** Every section came out whole and holds three records. */
export function completeSummary(): BackupManifestSummary {
    const domains = BACKUP_DOMAINS.map(({ key, restorability }) => ({
        key,
        restorability,
        status: 'complete' as const,
        records: 3,
        files: [],
    }));
    return {
        everworksBackupFormat: BACKUP_FORMAT_SENTINEL,
        formatVersion: '1.0',
        producedAt: '2026-12-20T10:02:00.000Z',
        producedBy: { build: 'test' },
        workspace: { id: 'workspace-1', slug: 'acme', displayName: 'Acme', kind: 'organization' },
        account: { id: 'user-1', displayName: 'Lena Hart', email: 'lena.hart@example.com' },
        options: { includeFullHistory: false },
        domains,
        files: { included: 2, bytes: 2048, omitted: 0 },
        exclusions: BACKUP_EXCLUSIONS,
        totals: { records: 45, bytes: 4096 },
    };
}

export function aBackup(overrides: Partial<WorkspaceBackup> = {}): WorkspaceBackup {
    return {
        id: 'backup-1',
        status: 'ready',
        failureReason: null,
        includeFullHistory: false,
        formatVersion: '1.0',
        requestedAt: '2026-12-20T10:00:00.000Z',
        startedAt: '2026-12-20T10:00:01.000Z',
        finishedAt: '2026-12-20T10:02:00.000Z',
        progressPercent: 100,
        currentDomain: null,
        domainsCompleted: 15,
        domainsTotal: 15,
        sizeBytes: 4096,
        fileCount: 2,
        omittedFileCount: 0,
        expiresAt: '2026-12-27T10:02:00.000Z',
        artifactDeletedAt: null,
        manifestSummary: completeSummary(),
        ...overrides,
    };
}

export function aRunningBackup(overrides: Partial<WorkspaceBackup> = {}): WorkspaceBackup {
    return aBackup({
        id: 'backup-2',
        status: 'running',
        finishedAt: null,
        progressPercent: 40,
        currentDomain: 'works',
        domainsCompleted: 6,
        sizeBytes: null,
        expiresAt: null,
        manifestSummary: null,
        ...overrides,
    });
}

export function anOverview(
    overrides: Partial<WorkspaceBackupOverview> = {},
): WorkspaceBackupOverview {
    return {
        backup: null,
        available: true,
        isOwner: true,
        limits: { retentionDays: 7, dailyAllowance: 3, historyPageSize: 20, domainCount: 15 },
        history: [],
        hasOlderHistory: false,
        ...overrides,
    };
}
