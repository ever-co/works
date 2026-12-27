import { INBOX_DECISION_KINDS } from '@ever-works/contracts';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { AgentRun } from '../../entities/agent-run.entity';

/** Alias of the Inbox item in every query {@link withOpenTaskDecisions} narrows. */
export const OPEN_TASK_DECISION_ALIAS = 'openDecision';

/** The Task a decision belongs to: the item's own link, else its run's Task (as My Decisions reads it). */
export const OPEN_TASK_DECISION_TASK_ID = 'COALESCE(openDecision.taskId, openDecisionRun.taskId)';

/**
 * Narrow a query over Inbox items (alias {@link OPEN_TASK_DECISION_ALIAS}) to the open decisions
 * of one user. The Task board counts, filters and links decisions; all three read them through
 * here, so a card, the header count and the filter cannot disagree on what is open.
 */
export function withOpenTaskDecisions<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>,
    userId: string,
): SelectQueryBuilder<T> {
    return query
        .leftJoin(
            AgentRun,
            'openDecisionRun',
            'openDecisionRun.id = openDecision.agentRunId AND openDecisionRun.userId = openDecision.userId',
        )
        .where('openDecision.userId = :openDecisionUserId')
        .andWhere('openDecision.status = :openDecisionStatus')
        .andWhere('openDecision.kind IN (:...openDecisionKinds)')
        .setParameters({
            openDecisionUserId: userId,
            openDecisionStatus: 'open',
            openDecisionKinds: [...INBOX_DECISION_KINDS],
        });
}
