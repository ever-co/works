import type { ScheduleBreakerScope, ScheduleBulkUndoResult } from '@/lib/api/schedules';
import { ROUTES } from '@/lib/constants';

/** What a person types to pause the workspace. The API wants this word in every language. */
export const PAUSE_EVERYTHING_WORD = 'PAUSE';

export interface PausableAgent {
    id: string;
    name: string | null;
}

export function breakerScopeOf(agentId: string | null): ScheduleBreakerScope {
    if (agentId) return { scope: 'agent', agentId };
    return { scope: 'workspace' };
}

/** The runs a pause does not stop: going on or waiting, of everybody or of one Agent. */
export function runsInFlightHref(agentId: string | null): string {
    const params = new URLSearchParams({ g: 'month', status: 'queued,running' });
    if (agentId) params.set('agent', agentId);
    return `${ROUTES.DASHBOARD_ACTIVITY_RUNS}&${params}`;
}

/** The phone keyboard writes a capital first letter only, so the case does not matter here. */
export function isPauseWordTyped(typed: string): boolean {
    return typed.trim().toUpperCase() === PAUSE_EVERYTHING_WORD;
}

type UndoTextKey =
    | 'undone'
    | 'undonePartly'
    | 'undoLeftAlone.changed'
    | 'undoLeftAlone.removed'
    | 'undoLeftAlone.failed';

const LEFT_ALONE_REASONS = ['changed', 'removed', 'failed'] as const;

/** `Resumed 46 of 47. 1 was changed after the pause and was left alone.` */
export function undoText(
    undone: ScheduleBulkUndoResult,
    t: (key: UndoTextKey, values: Record<string, number>) => string,
): string {
    const { restored, skipped, skippedReasons } = undone;
    if (skipped === 0) return t('undone', { count: restored });

    const sentences = [t('undonePartly', { restored, total: restored + skipped })];
    for (const reason of LEFT_ALONE_REASONS) {
        const count = skippedReasons[reason] ?? 0;
        if (count > 0) sentences.push(t(`undoLeftAlone.${reason}`, { count }));
    }
    return sentences.join(' ');
}
