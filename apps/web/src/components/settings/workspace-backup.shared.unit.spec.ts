import { describe, expect, it } from 'vitest';
import { aBackup, aRunningBackup, completeSummary } from './__tests__/workspace-backup.test-data';
import {
    arrangeBackups,
    backupFailureKey,
    backupPollDelay,
    isNearlyEmptyBackup,
    lastTakenBackup,
    sectionCount,
} from './workspace-backup.shared';

describe('the places of the backups on the card', () => {
    const older = aBackup({ id: 'older', finishedAt: '2026-12-01T10:00:00.000Z' });
    const newer = aBackup({ id: 'newer' });

    it('keeps the last file within reach while another backup runs', () => {
        const running = aRunningBackup();
        const arranged = arrangeBackups(running, [running, newer, older]);

        expect(arranged.running?.id).toBe(running.id);
        expect(arranged.latestFile?.id).toBe('newer');
        expect(arranged.earlier.map((backup) => backup.id)).toEqual(['older']);
    });

    it('names a failed attempt only while it is the latest one', () => {
        const failed = aBackup({ id: 'failed', status: 'failed', manifestSummary: null });

        expect(arrangeBackups(null, [failed, newer]).unfinished?.id).toBe('failed');
        expect(arrangeBackups(null, [newer, failed]).unfinished).toBeNull();
        expect(arrangeBackups(null, [newer, failed]).earlier.map(({ id }) => id)).toEqual([
            'failed',
        ]);
    });

    it('counts a backup whose file is gone as taken, and an attempt without a file as not', () => {
        const cancelled = aBackup({ id: 'cancelled', status: 'cancelled' });
        const expired = aBackup({ id: 'expired', status: 'expired' });

        expect(lastTakenBackup([cancelled, expired])?.id).toBe('expired');
        expect(lastTakenBackup([cancelled])).toBeNull();
    });
});

describe('what a backup holds', () => {
    it('does not count a section that failed or came out incomplete as written', () => {
        const summary = completeSummary();
        const domains = summary.domains.map((domain) => {
            if (domain.key === 'runs') return { ...domain, status: 'failed' as const };
            if (domain.key === 'tasks') return { ...domain, status: 'partial' as const };
            return domain;
        });
        const backup = aBackup({ manifestSummary: { ...summary, domains } });

        expect(sectionCount(backup)).toEqual({ done: 13, total: 15 });
    });

    it('calls a workspace with settings only nearly empty', () => {
        const summary = completeSummary();
        const domains = summary.domains.map((domain) => ({ ...domain, records: 0 }));
        const files = { ...summary.files, included: 0 };

        expect(isNearlyEmptyBackup(aBackup())).toBe(false);
        expect(
            isNearlyEmptyBackup(aBackup({ manifestSummary: { ...summary, domains, files } })),
        ).toBe(true);
    });

    it('has words for a reason it does not know', () => {
        expect(backupFailureKey('something_new')).toBe('internal');
        expect(backupFailureKey(null)).toBe('internal');
    });
});

describe('how often a running backup is asked about', () => {
    it('asks every 5 seconds for 5 minutes, then every 15 seconds', () => {
        expect(backupPollDelay(0)).toBe(5_000);
        expect(backupPollDelay(5 * 60_000 - 1)).toBe(5_000);
        expect(backupPollDelay(5 * 60_000)).toBe(15_000);
    });
});
