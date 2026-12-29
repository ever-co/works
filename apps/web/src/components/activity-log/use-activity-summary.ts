'use client';

import { useTranslations } from 'next-intl';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { formatActivitySummary } from './activity-summary';
import { useActivityTypeLabel } from './ActivityTypeBadge';
import { agentActivityPhrase, type AgentActivityPhrase } from './agent-activity-text';
import { namedActivity, type NamedActivity } from './named-activity-text';

type SummaryRow = Pick<
    ActivityLogEntry,
    'actionType' | 'action' | 'status' | 'summary' | 'details' | 'metadata' | 'agentName'
>;

/** What a row of the Log says, in the page's language; the stored summary where no text fits. */
export function useActivitySummary(): (activity: SummaryRow) => string {
    const tSummary = useTranslations('dashboard.activity.summary');
    const tEvent = useTranslations('dashboard.agentsPage.activity.events');
    const typeLabel = useActivityTypeLabel();

    const agentText = (phrase: AgentActivityPhrase): string => {
        if (phrase.from === 'events') {
            return tEvent(phrase.key);
        }
        if (phrase.key === 'skillUsed') {
            return tSummary('agents.skillUsed', { skill: phrase.skill });
        }
        if (phrase.key === 'fileEdited' || phrase.key === 'fileNotSaved') {
            return tSummary(`agents.${phrase.key}`, { file: phrase.file });
        }
        return tSummary(`agents.${phrase.key}`);
    };

    const recordText = (actionType: string, record: NamedActivity): string => {
        if (record.file?.change === 'added') {
            return tSummary('records.fileAdded', { file: record.file.name });
        }
        if (record.file?.change === 'removed') {
            return tSummary('records.fileRemoved', { file: record.file.name });
        }
        return typeLabel(actionType);
    };

    return (activity) => {
        const phrase = agentActivityPhrase(activity);
        if (phrase !== null) {
            const name = activity.agentName || tSummary('records.unnamedAgent');
            return tSummary('records.line', { name, what: agentText(phrase) });
        }
        const record = namedActivity(activity);
        if (record !== null) {
            const what = recordText(activity.actionType, record);
            const { name } = record;
            return name === null ? what : tSummary('records.line', { name, what });
        }
        return formatActivitySummary(activity, tSummary);
    };
}
