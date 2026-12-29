import type { EntityManager, SelectQueryBuilder } from 'typeorm';
import type { AgentScorecardSource } from '../../entities/agent.entity';
import { AgentRun } from '../../entities/agent-run.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { Task, TaskStatus } from '../../entities/task.entity';

interface CountWindow {
    from: Date;
    to: Date;
}

type TaskSource = Exclude<AgentScorecardSource, 'runs-completed'>;

interface CountRow {
    agentId: string;
    total: number | string;
}

/**
 * When a merge was seen: the last read of a pull request is the one that found
 * it merged, because a merged one is never read again (`ciCheckedAt`). A Task
 * that was completed without such a read has its own completion.
 */
const MERGE_SEEN_AT = 'COALESCE(task.ciCheckedAt, task.completedAt)';

async function countCompletedRuns(
    manager: EntityManager,
    agentIds: readonly string[],
    window: CountWindow,
): Promise<CountRow[]> {
    return manager
        .createQueryBuilder(AgentRun, 'run')
        .select('run.agentId', 'agentId')
        .addSelect('COUNT(*)', 'total')
        .where('run.agentId IN (:...agentIds)', { agentIds: [...agentIds] })
        .andWhere('run.status = :completed', { completed: 'completed' })
        .andWhere('run.finishedAt >= :from', { from: window.from })
        .andWhere('run.finishedAt < :to', { to: window.to })
        .groupBy('run.agentId')
        .getRawMany<CountRow>();
}

function whereCounted(
    qb: SelectQueryBuilder<Task>,
    source: TaskSource,
    window: CountWindow,
): SelectQueryBuilder<Task> {
    if (source === 'tasks-done') {
        qb.where('task.status = :done', { done: TaskStatus.DONE });
        qb.andWhere('task.completedAt >= :from').andWhere('task.completedAt < :to');
    } else {
        qb.where('task.prState = :merged', { merged: 'merged' });
        qb.andWhere(`${MERGE_SEEN_AT} >= :from`).andWhere(`${MERGE_SEEN_AT} < :to`);
    }
    return qb.setParameters({ from: window.from, to: window.to });
}

/**
 * Tasks by the Agent that works on them: each of its agent assignees, or, only
 * for a Task without one, its own `agentId` (the rule of
 * `AgentRepository.hasOpenAssignedTasks`). No Task is in both halves.
 */
async function countTasks(
    manager: EntityManager,
    source: TaskSource,
    agentIds: readonly string[],
    window: CountWindow,
): Promise<CountRow[]> {
    const ids = [...agentIds];
    const assigned = whereCounted(manager.createQueryBuilder(Task, 'task'), source, window)
        .innerJoin(TaskAssignee, 'assignee', 'assignee.taskId = task.id')
        .andWhere('assignee.assigneeType = :assigneeType', { assigneeType: 'agent' })
        .andWhere('assignee.assigneeId IN (:...agentIds)', { agentIds: ids })
        .select('assignee.assigneeId', 'agentId')
        .addSelect('COUNT(*)', 'total')
        .groupBy('assignee.assigneeId')
        .getRawMany<CountRow>();

    const ownedQb = whereCounted(manager.createQueryBuilder(Task, 'task'), source, window);
    const anyAgentAssigneeSql = ownedQb
        .subQuery()
        .select('1')
        .from(TaskAssignee, 'anyAssignee')
        .where('anyAssignee.taskId = task.id')
        .andWhere('anyAssignee.assigneeType = :assigneeType')
        .getQuery();
    const owned = ownedQb
        .andWhere('task.agentId IN (:...agentIds)', { agentIds: ids })
        .andWhere(`NOT EXISTS ${anyAgentAssigneeSql}`)
        .setParameter('assigneeType', 'agent')
        .select('task.agentId', 'agentId')
        .addSelect('COUNT(*)', 'total')
        .groupBy('task.agentId')
        .getRawMany<CountRow>();

    const [assignedRows, ownedRows] = await Promise.all([assigned, owned]);
    return [...assignedRows, ...ownedRows];
}

/**
 * How much of `source` each Agent has inside `[from, to)`, counted in the
 * database. An Agent with nothing is absent from the map.
 */
export async function countForScorecards(
    manager: EntityManager,
    source: AgentScorecardSource,
    agentIds: readonly string[],
    window: CountWindow,
): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    if (agentIds.length === 0) return totals;
    const rows =
        source === 'runs-completed'
            ? await countCompletedRuns(manager, agentIds, window)
            : await countTasks(manager, source, agentIds, window);
    for (const row of rows) {
        const before = totals.get(row.agentId) ?? 0;
        totals.set(row.agentId, before + Number(row.total));
    }
    return totals;
}
