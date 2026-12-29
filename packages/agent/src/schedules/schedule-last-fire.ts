import type { FleetScheduleLastRun } from '@ever-works/contracts';
import type { Work } from '../entities/work.entity';
import type { WorkUpstreamState } from '../entities/work-upstream-state.entity';
import type { ScheduleFire } from './schedule-fires';

/** Three sources keep no list of their runs, only the latest one. */

export function fireOfSourceCheck(
    work: Pick<Work, 'id' | 'sourceValidationLastRunAt'>,
): ScheduleFire | null {
    if (!work.sourceValidationLastRunAt) return null;
    return {
        at: work.sourceValidationLastRunAt,
        outcome: 'ran',
        evidence: 'sourceRecord',
        link: `/works/${work.id}`,
    };
}

export function fireOfUpstreamSync(
    state: Pick<WorkUpstreamState, 'syncStartedAt' | 'syncFinishedAt' | 'lastSyncResult'>,
    link: string,
): ScheduleFire | null {
    const wasPaused = state.lastSyncResult === 'paused';
    if (!state.syncFinishedAt || !state.lastSyncResult || wasPaused) return null;
    const at = startOfFinishedSync(state.syncStartedAt, state.syncFinishedAt);
    if (state.lastSyncResult === 'skipped') {
        return {
            at,
            outcome: 'did-not-run',
            evidence: 'sourceRecord',
            link,
            reasonKey: 'syncSkipped',
        };
    }
    const outcome = state.lastSyncResult === 'failed' ? 'failed' : 'ran';
    return { at, outcome, evidence: 'sourceRecord', link };
}

/** The stored start is already the next one's while a sync is under way. */
function startOfFinishedSync(startedAt: Date | null | undefined, finishedAt: Date): Date {
    const belongsToIt = startedAt && startedAt.getTime() <= finishedAt.getTime();
    return belongsToIt ? startedAt : finishedAt;
}

export function fireOfCommandRun(
    run: FleetScheduleLastRun | null,
    link: string,
): ScheduleFire | null {
    if (!run) return null;
    const at = new Date(run.scheduledFor ?? run.startedAt);
    const base = { at, evidence: 'sourceRecord' as const, link };
    switch (run.status) {
        case 'running':
            return { ...base, outcome: 'running' };
        case 'done':
            return { ...base, outcome: 'ran' };
        case 'skipped-offline':
            return { ...base, outcome: 'did-not-run', reasonKey: 'computerOffline' };
        case 'skipped-overlap':
            return { ...base, outcome: 'did-not-run', reasonKey: 'stillRunning' };
        default:
            return { ...base, outcome: 'failed' };
    }
}
