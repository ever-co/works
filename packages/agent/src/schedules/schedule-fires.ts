import { config } from '../config';
import {
    SCHEDULE_FIRE_WINDOW_MS,
    type ScheduleOccurrence,
    type ScheduleOccurrenceReasonKey,
} from './schedule-calendar.types';

/** Something a source recorded about one of its runs. */
export interface ScheduleFire {
    at: Date;
    outcome: 'running' | 'ran' | 'failed' | 'did-not-run' | 'unknown';
    evidence: 'run' | 'sourceRecord';
    runId?: string | null;
    link?: string | null;
    durationMs?: number | null;
    costCents?: number | null;
    reasonKey?: ScheduleOccurrenceReasonKey | null;
}

const DAY_MS = 86_400_000;

/** Runs older than this are deleted here. Null when they are kept for good. */
export function oldestKeptRun(now: Date): Date | null {
    const days = config.agents.getRunRetentionDays();
    const deletesRuns = days > 0 && config.agents.isRunRetentionEnabled();
    if (!deletesRuns) return null;
    return new Date(now.getTime() - days * DAY_MS);
}

/** A run may be recorded a moment before the full minute it was due at. */
const EARLY_MS = 60_000;

/**
 * Give each fire to the time it belongs to: the latest one at or before it,
 * and only when there is none in reach the next one. So a missed 09:00 stays
 * missed when 09:05 ran. Both lists are in order; a time gets one fire.
 */
export function matchFires(times: Date[], fires: ScheduleFire[]): Map<number, ScheduleFire> {
    const matched = new Map<number, ScheduleFire>();
    let last = -1;
    for (const fire of fires) {
        const reach = fire.at.getTime() + EARLY_MS;
        while (last + 1 < times.length && times[last + 1].getTime() <= reach) {
            last += 1;
        }
        const candidates = [last, last + 1];
        const index = candidates.find((candidate) => {
            const isFree = candidate >= 0 && candidate < times.length && !matched.has(candidate);
            return isFree && isInReach(times[candidate], fire);
        });
        if (index !== undefined) matched.set(index, fire);
    }
    return matched;
}

function isInReach(time: Date, fire: ScheduleFire): boolean {
    return Math.abs(fire.at.getTime() - time.getTime()) <= SCHEDULE_FIRE_WINDOW_MS;
}

export function occurrenceOfFire(
    scheduleId: string,
    expectedAt: Date,
    fire: ScheduleFire,
): ScheduleOccurrence {
    return {
        scheduleId,
        expectedAt: expectedAt.toISOString(),
        outcome: fire.outcome,
        evidence: fire.evidence,
        runId: fire.runId ?? null,
        link: fire.link ?? null,
        durationMs: fire.durationMs ?? null,
        costCents: fire.costCents ?? null,
        reasonKey: fire.reasonKey ?? null,
    };
}

export function occurrenceWithoutFire(
    scheduleId: string,
    expectedAt: Date,
    outcome: ScheduleOccurrence['outcome'],
    reasonKey: ScheduleOccurrenceReasonKey | null = null,
): ScheduleOccurrence {
    return {
        scheduleId,
        expectedAt: expectedAt.toISOString(),
        outcome,
        evidence: 'none',
        runId: null,
        link: null,
        durationMs: null,
        costCents: null,
        reasonKey,
    };
}
