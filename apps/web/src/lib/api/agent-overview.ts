import 'server-only';
import type { RunCalendarDay } from '@ever-works/contracts';
import { calendarDateIn } from '@/components/runs/runs.shared';
import { calendarDaysUntil, fillRunDays, monthsOfDays, RUN_CHART_DAYS } from '@/lib/agent-run-days';
import { notificationPreferencesAPI } from './notification-preferences';
import { runsAPI } from './runs';
import { tasksAPI, type Task } from './tasks';

export const RECENT_TASKS_LIMIT = 5;

/** `null` when the read failed, so the page can tell that from "no Tasks yet". */
export async function readAgentRecentTasks(agentId: string): Promise<Task[] | null> {
    try {
        const page = await tasksAPI.list({ involvedAgentId: agentId, limit: RECENT_TASKS_LIMIT });
        return page.data;
    } catch {
        return null;
    }
}

export interface AgentRunDays {
    days: RunCalendarDay[];
    /** There were more runs than the server counts; the newest days may be incomplete. */
    isIncomplete: boolean;
}

async function readTimeZone(): Promise<string> {
    try {
        const { preference } = await notificationPreferencesAPI.getPreferences();
        return preference?.timezone || 'UTC';
    } catch {
        return 'UTC';
    }
}

/** The runs of the last 30 days, per day in the time zone the person chose. */
export async function readAgentRunDays(agentId: string): Promise<AgentRunDays | null> {
    const timezone = await readTimeZone();
    const days = calendarDaysUntil(calendarDateIn(timezone), RUN_CHART_DAYS);
    const query = { timezone, filters: { agentIds: [agentId] } };
    try {
        const months = await Promise.all(
            monthsOfDays(days).map((month) => runsAPI.calendar(month, query)),
        );
        return {
            days: fillRunDays(
                days,
                months.flatMap((month) => month.days),
            ),
            isIncomplete: months.some((month) => month.truncated),
        };
    } catch {
        return null;
    }
}
