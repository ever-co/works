/**
 * How the unified Schedules view controls the schedules a Work owns: its
 * scheduled content update and its data sync.
 *
 * A port, like `NODE_SCHEDULE_PORT`: starting a content update reaches the
 * generation graph and the data sync lives in the API, and neither may be
 * dragged into the Schedules module. The API binds it to the services behind
 * the Work's own routes, so the same rights and the same checks apply.
 * `@Optional()` where it is read: unbound, these controls answer 503.
 */

import type { ScheduledRunSkip } from '../services/types/scheduled-run-skip.types';

/** What a data sync that was started by hand came to. */
export type WorkSyncOutcome =
    | 'synced'
    /** Still running when the answer had to go out; its result goes to Activity. */
    | 'started'
    | 'skipped'
    | 'failed';

export interface WorkSyncAnswer {
    outcome: WorkSyncOutcome;
    /** Machine reason of a skipped or failed sync, else null. */
    reason: string | null;
}

export interface WorkScheduleControl {
    /**
     * Start the Work's scheduled update now. The update goes on after the answer; an answer that
     * is not null says why nothing started.
     */
    runUpdate(workId: string, actor: { userId: string }): Promise<ScheduledRunSkip | null>;
    pauseUpdates(workId: string, actor: { userId: string }): Promise<unknown>;
    resumeUpdates(workId: string, actor: { userId: string }): Promise<unknown>;
    /** Sync the Work with its data repository now. */
    syncData(workId: string, actor: { userId: string }): Promise<WorkSyncAnswer>;
}

export const WORK_SCHEDULE_PORT = 'WORK_SCHEDULE_PORT' as const;
