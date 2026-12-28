import type { ScheduleSourceType } from './schedule-view.types';

/** One pause covers at most this many schedules; a larger scope is refused before any write. */
export const SCHEDULE_BULK_PAUSE_LIMIT = 500;

/** How long a pause of many schedules can be undone. */
export const SCHEDULE_UNDO_WINDOW_MS = 15 * 60_000;

/** What a person types to pause a whole workspace. The same word in every language. */
export const SCHEDULE_PAUSE_ALL_WORD = 'PAUSE';

export type ScheduleBreakerScopeKind = 'workspace' | 'agent';

export interface ScheduleBreakerScope {
    scope: ScheduleBreakerScopeKind;
    /** The Agent, for the scope `agent`. */
    agentId?: string | null;
}

/** What a pause would do, asked before the person confirms it. */
export interface SchedulePausePreview {
    scope: ScheduleBreakerScopeKind;
    agentId: string | null;
    agentName: string | null;
    /** How many schedules would be paused. */
    count: number;
    includesHeartbeat: boolean;
    /** Missions among them: pausing the cadence of one pauses the whole Mission. */
    missionCount: number;
    /** On, but not this person's to pause, or steered elsewhere (a data sync, a link check). */
    leftOutCount: number;
    /** Runs that are going on or waiting. A pause never stops them. */
    inFlightRunCount: number;
    limit: number;
    tooMany: boolean;
    /** Kinds of schedules that could not be read, so none of them would be paused. */
    degraded: ScheduleSourceType[];
}

/** A pause of many schedules that can still be undone. */
export interface ScheduleBulkPause {
    bulkActionId: string;
    scope: ScheduleBreakerScopeKind;
    agentId: string | null;
    agentName: string | null;
    pausedCount: number;
    pausedAt: string;
    undoUntil: string;
    /** From this answer on, so a page with a wrong clock closes Undo at the right moment. */
    undoSecondsLeft: number;
}

export interface ScheduleBulkPauseResult extends ScheduleBulkPause {
    includedHeartbeat: boolean;
    inFlightRunCount: number;
    /** On before and still on: left out, or its pause failed. */
    skipped: number;
    degraded: ScheduleSourceType[];
}

/** Why an undo left a schedule alone. */
export type ScheduleUndoSkipReason = 'changed' | 'removed' | 'failed';

export interface ScheduleBulkUndoResult {
    bulkActionId: string;
    restored: number;
    skipped: number;
    skippedReasons: Partial<Record<ScheduleUndoSkipReason, number>>;
}
