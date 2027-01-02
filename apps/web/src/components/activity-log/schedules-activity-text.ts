import type { ActivityLogEntry } from '@/lib/api/activity-log';

export type SchedulesSummaryKey =
    'schedules.pausedTogether' | 'schedules.pausedTogetherOfAgent' | 'schedules.resumedTogether';

export interface SchedulesSentence {
    key: SchedulesSummaryKey;
    count?: number;
    agent?: string;
    restored?: number;
    total?: number;
}

const PAUSED_ACTIONS = new Set(['schedules.paused_together', 'schedules.paused_together.undone']);
const RESUMED_ACTION = 'schedules.resumed_together';

/** Many schedules paused or resumed at once: the counts are in `details`. */
export function schedulesActivitySentence(
    activity: Pick<ActivityLogEntry, 'action' | 'details'>,
): SchedulesSentence | null {
    const { action, details } = activity;
    if (!details) return null;
    if (PAUSED_ACTIONS.has(action)) return pausedSentence(details);
    if (action === RESUMED_ACTION) return resumedSentence(details);
    return null;
}

function pausedSentence(details: Record<string, unknown>): SchedulesSentence | null {
    const { pausedCount: count, forAgentName: agent } = details;
    if (typeof count !== 'number') return null;
    if (typeof agent === 'string') return { key: 'schedules.pausedTogetherOfAgent', count, agent };
    if (details.scope !== 'workspace') return null;
    return { key: 'schedules.pausedTogether', count };
}

function resumedSentence(details: Record<string, unknown>): SchedulesSentence | null {
    const { restored, total } = details;
    const isCounted = typeof restored === 'number' && typeof total === 'number';
    if (!isCounted) return null;
    return { key: 'schedules.resumedTogether', restored, total };
}
