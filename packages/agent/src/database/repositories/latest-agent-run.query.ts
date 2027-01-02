import type { EntityManager } from 'typeorm';
import { AgentRun, type AgentRunStatus } from '../../entities/agent-run.entity';

/** An Agent's most recent run that has ENDED — what its card calls "Last run". */
export interface LatestEndedAgentRun {
    runId: string;
    /** `completed`, `failed` or `cancelled`. */
    status: AgentRunStatus;
    finishedAt: Date;
}

const ENDED_STATUSES: readonly AgentRunStatus[] = ['completed', 'failed', 'cancelled'];

/** Agents per statement; a list page is far below it. */
const CHUNK = 200;

/**
 * Per Agent, its most recent ENDED run of any kind — a cloud Task run, a fleet
 * run, a heartbeat, a chat reply — read from `agent_runs`, for a whole page of
 * Agents in one statement (per {@link CHUNK} ids).
 *
 * Deliberately not `agents.lastRunAt` / `lastRunStatus`: those mean the
 * HEARTBEAT's last run (the Schedules page and Home's Today read them so), and
 * only the heartbeat claim and release write them.
 *
 * Portable SQL, the same on Postgres and SQLite (the e2e stack): a grouped
 * `MAX(finishedAt)` per Agent, joined back to its row (`DISTINCT ON` is
 * Postgres-only). A run still queued or running is not an ended run, so an
 * Agent working right now shows the run before it; its live state is its
 * status. Two runs that ended in the same instant are rare and equivalent for
 * this purpose; the first returned is kept.
 *
 * Both halves read `idx_agent_runs_agent_finished (agentId, finishedAt)`
 * (migration `1797700000000-AddAgentRunLatestEndedIndex`): the join back is one
 * index seek per Agent. Keep that join on exactly those two columns.
 *
 * Agents with no ended run are absent from the map.
 */
export async function findLatestEndedRunsByAgent(
    manager: EntityManager,
    agentIds: readonly string[],
): Promise<Map<string, LatestEndedAgentRun>> {
    const out = new Map<string, LatestEndedAgentRun>();
    const rows = await latestEndedRows(manager, agentIds);
    for (const run of rows) {
        if (!run.agentId || !run.finishedAt || out.has(run.agentId)) continue;
        out.set(run.agentId, { runId: run.id, status: run.status, finishedAt: run.finishedAt });
    }
    return out;
}

/**
 * Per Agent, the AI account behind the last ended run that got an answer from a
 * model. An Agent that never got one, or that was answered without an account
 * of the workspace, is absent.
 */
export async function findLastModelAccountByAgent(
    manager: EntityManager,
    agentIds: readonly string[],
): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const rows = await latestEndedRows(manager, agentIds, { onlyAnswered: true });
    for (const run of rows) {
        const accountId = run.modelRouting?.accountId;
        if (!run.agentId || !accountId || out.has(run.agentId)) continue;
        out.set(run.agentId, accountId);
    }
    return out;
}

async function latestEndedRows(
    manager: EntityManager,
    agentIds: readonly string[],
    options: { onlyAnswered?: boolean } = {},
): Promise<AgentRun[]> {
    const ids = [...new Set(agentIds)].filter((id) => typeof id === 'string' && id.length > 0);
    const e = (identifier: string) => manager.connection.driver.escape(identifier);
    const columns = ['run.id', 'run.agentId', 'run.status', 'run.finishedAt'];
    if (options.onlyAnswered) columns.push('run.modelRouting');
    const found: AgentRun[] = [];

    for (let offset = 0; offset < ids.length; offset += CHUNK) {
        const chunk = ids.slice(offset, offset + CHUNK);
        const rows = await manager
            .createQueryBuilder(AgentRun, 'run')
            .select(columns)
            .innerJoin(
                (latest) => {
                    latest
                        .select('ended.agentId', 'agentId')
                        .addSelect('MAX(ended.finishedAt)', 'finishedAt')
                        .from(AgentRun, 'ended')
                        .where('ended.agentId IN (:...latestRunAgentIds)')
                        .andWhere('ended.status IN (:...latestRunStatuses)')
                        .andWhere('ended.finishedAt IS NOT NULL')
                        .groupBy('ended.agentId');
                    if (options.onlyAnswered) latest.andWhere('ended.modelRouting IS NOT NULL');
                    return latest;
                },
                'latest',
                `${e('latest')}.${e('agentId')} = run.agentId AND ${e('latest')}.${e('finishedAt')} = run.finishedAt`,
            )
            .where('run.status IN (:...latestRunStatuses)')
            .setParameters({ latestRunAgentIds: chunk, latestRunStatuses: [...ENDED_STATUSES] })
            .getMany();
        found.push(...rows);
    }
    return found;
}
