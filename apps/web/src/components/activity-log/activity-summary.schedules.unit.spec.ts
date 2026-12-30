import { describe, expect, it } from 'vitest';
import { formatActivitySummary } from './activity-summary';

type Activity = Parameters<typeof formatActivitySummary>[0];

const inWords = (key: string, values?: object) => `${key} ${JSON.stringify(values)}`;

function sentence(action: string, details: Record<string, unknown>): string {
    const activity = {
        actionType: 'schedule_paused',
        action,
        status: 'completed',
        summary: 'As the API stored it',
        details,
    } as Activity;
    return formatActivitySummary(activity, inWords);
}

describe('formatActivitySummary for many schedules at once', () => {
    it('names how many were paused, and whose', () => {
        const paused = { scope: 'workspace', pausedCount: 12, forAgentName: null };
        expect(sentence('schedules.paused_together', paused)).toBe(
            'schedules.pausedTogether {"count":12}',
        );
        const ofNora = { scope: 'agent', pausedCount: 2, forAgentName: 'Nora' };
        expect(sentence('schedules.paused_together.undone', ofNora)).toBe(
            'schedules.pausedTogetherOfAgent {"count":2,"agent":"Nora"}',
        );
    });

    it('names how many were resumed out of how many', () => {
        expect(sentence('schedules.resumed_together', { restored: 46, total: 47 })).toBe(
            'schedules.resumedTogether {"restored":46,"total":47}',
        );
    });

    it('keeps the stored sentence for one schedule and for an entry without counts', () => {
        expect(sentence('schedule_paused', { scheduleId: 'recurring_task:1' })).toBe(
            'As the API stored it',
        );
        expect(sentence('schedules.paused_together', { scope: 'agent', pausedCount: 1 })).toBe(
            'As the API stored it',
        );
    });
});
