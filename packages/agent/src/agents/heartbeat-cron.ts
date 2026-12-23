import {
    matchesParsedCron,
    matchesParsedCronDay,
    parseCron,
    type ParsedCron,
} from '../missions/cron-matcher';

/** How far the search looks by default: about 13 months. */
const DEFAULT_LOOKAHEAD_MINUTES = 60 * 24 * 400;

/**
 * How far it looks for a rule on 29 February: the longest wait between two,
 * eight years, across a century year that has none (2096 to 2104).
 */
const LEAP_DAY_LOOKAHEAD_MINUTES = 60 * 24 * 366 * 8;

/**
 * The default window for `parsed`. Only a rule whose day and month ask for
 * 29 February gets the long one, so a rule that never comes still ends after
 * about 400 days of cheap day checks.
 */
function defaultLookaheadMinutes(parsed: ParsedCron): number {
    const inFebruary = parsed.month.has(2);
    const onThe29th = parsed.domRestricted && parsed.dayOfMonth.has(29);
    const asksForLeapDay = inFebruary && onThe29th;
    if (asksForLeapDay) {
        return LEAP_DAY_LOOKAHEAD_MINUTES;
    }
    return DEFAULT_LOOKAHEAD_MINUTES;
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 6.
 *
 * Compute the next UTC time on or after `from` (exclusive) at which
 * the given Agent heartbeat cron expression fires.
 *
 * The Agent dispatcher fires once per dispatch interval and picks
 * up rows whose `nextHeartbeatAt <= now`. After a successful run we
 * call this to recompute the next slot — passing the *previous*
 * scheduled fire time (not `Date.now()`) so a late dispatcher
 * doesn't double-slip the cadence.
 *
 * `cadence === 'manual'` returns `null` (manual Agents are dispatched
 * exclusively via `POST /agents/:id/run-now`).
 *
 * Strategy: parse the expression once, then iterate forward minute by
 * minute up to `maxLookaheadMinutes`, going straight to the next UTC
 * midnight from any day whose date cannot match. This is intentionally
 * simple, so we don't pull in a heavyweight cron-parser dependency. The cap
 * defaults to ~13 months which covers anything a sane Agent cadence would
 * express, and to eight years for a rule on 29 February.
 *
 * Returns `null` if no match is found in the lookahead window, OR
 * if the cron expression fails to parse — callers must handle null:
 * for a scheduled cadence (see `isScheduledCadence`) the Agent has
 * nothing left to run on, and
 * `AgentScheduleDispatcherService.pauseForUnschedulableCadence` pauses
 * it with a stated reason, an activity row and an error log line.
 */
export function computeNextHeartbeat(
    cadence: string | null,
    from: Date = new Date(),
    maxLookaheadMinutes?: number,
): Date | null {
    if (!cadence) return null;
    if (cadence === 'manual') return null;

    let parsed: ParsedCron;
    try {
        parsed = parseCron(cadence);
    } catch {
        return null;
    }

    // Start at the next whole minute strictly after `from`. We never
    // return a value at or before `from` because the dispatcher's
    // `findDueForHeartbeat` would re-pick the row on the same tick.
    const cursor = new Date(Math.floor(from.getTime() / 60_000) * 60_000 + 60_000);
    const lookaheadMinutes = maxLookaheadMinutes ?? defaultLookaheadMinutes(parsed);
    const end = cursor.getTime() + lookaheadMinutes * 60_000;

    while (cursor.getTime() < end) {
        const dayCanMatch = matchesParsedCronDay(parsed, cursor);
        if (!dayCanMatch) {
            cursor.setUTCHours(24, 0, 0, 0);
            continue;
        }
        if (matchesParsedCron(parsed, cursor)) {
            return cursor;
        }
        cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
    }
    return null;
}

/** A scheduled heartbeat its budget refused is tried again at most once an hour. */
export const BUDGET_REFUSAL_RETRY_MS = 60 * 60_000;

/**
 * The next slot of an Agent whose scheduled heartbeat its budget refused.
 * Taking the next slot as usual made a capped Agent on a five-minute cadence
 * record a refused run, and a "budget exceeded" activity, every five minutes
 * until its period ended: about 7,000 over 25 days.
 *
 * The retry is the first slot at least an hour after the refused one, so a
 * cadence of an hour or slower keeps its own rhythm, and a faster one sees a
 * cap raised by any means within the hour. It is never later than the first
 * slot of the next budget period, and never at or before `now`.
 */
export function nextHeartbeatAfterBudgetRefusal(
    cadence: string | null,
    refusedSlot: Date,
    periodEnd: Date | null,
    now: Date = new Date(),
): Date | null {
    const nextSlot = computeNextHeartbeat(cadence, now);
    if (!nextSlot) return null;
    let retryFrom = refusedSlot.getTime() + BUDGET_REFUSAL_RETRY_MS;
    const periodEndsFirst = periodEnd !== null && periodEnd.getTime() < retryFrom;
    if (periodEndsFirst) {
        retryFrom = periodEnd.getTime();
    }
    if (Number.isNaN(retryFrom) || retryFrom <= now.getTime()) return nextSlot;
    // One millisecond back so a slot that falls exactly on `retryFrom` counts.
    const retrySlot = computeNextHeartbeat(cadence, new Date(retryFrom - 1));
    return retrySlot ?? nextSlot;
}

/**
 * True when the cadence asks for automatic heartbeats: a cron string, not
 * `null` and not `'manual'`. A scheduled cadence for which
 * `computeNextHeartbeat` answers `null` is one the Agent can no longer
 * run on; a manual one answers `null` by design.
 */
export function isScheduledCadence(cadence: string | null | undefined): cadence is string {
    if (!cadence) return false;
    return cadence !== 'manual';
}
