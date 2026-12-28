import {
    inboxAnswerStartedRunId,
    inboxAnswerUndo,
    isInboxDecisionKind,
    INBOX_ANSWER_UNDO_WINDOW_MS,
    type InboxAnswerUndo,
    type InboxItemDto,
} from '@ever-works/contracts';
import type { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { InboxItem } from '../entities/inbox-item.entity';

type RunStarts = Pick<AgentRunRepository, 'findNeverBegan'>;

/** An answered question, approval or escalation of the platform: the only items undo is about. */
export function holdsUndoableAnswer(row: InboxItem): boolean {
    if (row.status !== 'answered' || !isInboxDecisionKind(row.kind)) return false;
    const filedByIntegration = row.origin === 'integration' || row.sourceType === 'integration';
    return !filedByIntegration;
}

/**
 * Add the undo state to the items that have one. One read of the runs at most,
 * and none unless an answer of the last ten minutes started a run.
 */
export async function withUndoStates<T extends InboxItemDto>(
    runs: RunStarts,
    rows: readonly InboxItem[],
    items: T[],
    now: Date = new Date(),
): Promise<T[]> {
    if (!rows.some(holdsUndoableAnswer)) return items;
    const states = await readUndoStates(runs, rows, now);
    return items.map((item) => {
        const undo = states.get(item.id);
        return undo ? { ...item, undo } : item;
    });
}

/** The undo state of each row that has one, by item id. */
export async function readUndoStates(
    runs: RunStarts,
    rows: readonly InboxItem[],
    now: Date = new Date(),
): Promise<Map<string, InboxAnswerUndo>> {
    const answered = rows.filter(holdsUndoableAnswer);
    const started = startedRunIdsInWindow(answered, now);
    const neverBegan = started.length > 0 ? await runs.findNeverBegan(started) : new Set<string>();
    const states = new Map<string, InboxAnswerUndo>();
    for (const row of answered) {
        const startedRunId = inboxAnswerStartedRunId(row.answerEffect);
        const undo = inboxAnswerUndo({
            answeredAt: row.answeredAt,
            effect: row.answerEffect,
            runBegan: startedRunId === null || !neverBegan.has(startedRunId),
            now,
        });
        if (undo) states.set(row.id, undo);
    }
    return states;
}

function startedRunIdsInWindow(rows: readonly InboxItem[], now: Date): string[] {
    const opensAt = now.getTime() - INBOX_ANSWER_UNDO_WINDOW_MS;
    const ids: string[] = [];
    for (const row of rows) {
        const answeredAt = row.answeredAt ? new Date(row.answeredAt).getTime() : 0;
        const startedRunId = inboxAnswerStartedRunId(row.answerEffect);
        if (startedRunId && answeredAt > opensAt) ids.push(startedRunId);
    }
    return ids;
}
