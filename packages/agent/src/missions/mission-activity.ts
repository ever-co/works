import type { ActivityLog } from '../entities/activity-log.entity';
import { ActivityActionType, type ActivityStatus } from '../entities/activity-log.types';

/** The records the Mission page's Activity box shows; every one of them stores `missionId`. */
export const MISSION_ACTIVITY_ACTION_TYPES: readonly ActivityActionType[] = [
    ActivityActionType.MISSION_CREATED,
    ActivityActionType.MISSION_PAUSED,
    ActivityActionType.MISSION_RESUMED,
    ActivityActionType.MISSION_COMPLETED,
    ActivityActionType.MISSION_FAILED,
    ActivityActionType.MISSION_TICK,
    ActivityActionType.MISSION_TICK_CAPPED,
    ActivityActionType.MISSION_NOTHING_TO_FILE,
    ActivityActionType.IDEA_GENERATED,
];

/** Rows of one page of `GET /me/missions/:id/activity`. */
export const MISSION_ACTIVITY_PAGE_SIZE = 25;
export const MISSION_ACTIVITY_MAX_PAGE_SIZE = 100;

/** What started a run, stored with it: the Mission's own type may change afterwards. */
export type MissionRunTrigger = 'schedule' | 'manual';

/** The details the page writes its sentences from. Anything else a record stores stays out. */
const MISSION_ACTIVITY_TEXTS = ['outcome', 'reason', 'message', 'trigger'] as const;
const MISSION_ACTIVITY_COUNTS = [
    'count',
    'ideasCreated',
    'ideasQueued',
    'tasksFiled',
    'outstanding',
    'cap',
] as const;

export type MissionActivityDetails = Partial<
    Record<(typeof MISSION_ACTIVITY_TEXTS)[number], string> &
        Record<(typeof MISSION_ACTIVITY_COUNTS)[number], number>
>;

export interface MissionActivityEntry {
    id: string;
    actionType: ActivityActionType;
    status: ActivityStatus;
    createdAt: Date;
    details: MissionActivityDetails;
}

/** One page of a Mission's activity, newest first, in the envelope of the Task activity feed. */
export interface MissionActivityPage {
    data: MissionActivityEntry[];
    meta: { total: number };
}

export function toMissionActivityEntry(row: ActivityLog): MissionActivityEntry {
    return {
        id: row.id,
        actionType: row.actionType,
        status: row.status,
        createdAt: row.createdAt,
        details: pickDetails(row.details),
    };
}

function pickDetails(stored: Record<string, unknown> | null | undefined): MissionActivityDetails {
    const details: MissionActivityDetails = {};
    if (!stored) return details;
    for (const key of MISSION_ACTIVITY_TEXTS) {
        const value = stored[key];
        if (typeof value === 'string') details[key] = value;
    }
    for (const key of MISSION_ACTIVITY_COUNTS) {
        const value = stored[key];
        if (typeof value === 'number') details[key] = value;
    }
    return details;
}
