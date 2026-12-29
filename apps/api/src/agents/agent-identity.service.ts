import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    AgentEscalationRepository,
    AgentLiveBlockService,
    AgentRunRepository,
    AGENT_NOTES_PREVIEW,
    buildAgentStatus,
    QUEUED_REASON_AGENT_PAUSED,
    type AgentLiveBlock,
    type AgentNotesPreview,
    type AgentDto,
} from '@ever-works/agent/agents';
import { AgentApprovalsService } from '@ever-works/agent/agent-approvals';
import { TaskRepository } from '@ever-works/agent/tasks-domain';
import {
    AGENT_HELD_WORK_PAGE_SIZE,
    type AgentHeldWorkDto,
    type AgentHeldWorkItemDto,
    type AgentIdentityDto,
    type AgentStatusDto,
} from '@ever-works/contracts';
import type { AgentRun } from '@ever-works/agent/entities';

/**
 * The columns the status half is derived from.
 *
 * Structural on purpose: the full `AgentDto` the card is built from and
 * the narrow row the batched roster read selects both satisfy it, so
 * ONE resolver serves both and the two can never tell different stories
 * about the same agent.
 */
export interface AgentStatusSource {
    id: string;
    status: string;
    haltReason?: string | null;
    haltNote?: string | null;
    haltedAt?: Date | null;
    haltedRunId?: string | null;
    haltDetail?: { subjectLabel?: string } | null;
    haltRepeatCount?: number | null;
    errorCount?: number | null;
    lastRunAt?: Date | null;
    nextHeartbeatAt?: Date | null;
    /** Set while the heartbeat alone is paused: `nextHeartbeatAt` is kept but will not fire. */
    heartbeatPausedAt?: Date | null;
}

/** A paused or archived agent states that, whatever else is true about it. */
const STATUSES_THAT_SAY_IT_ALL: ReadonlySet<string> = new Set(['paused', 'archived']);

/** Nothing blocks an agent that starts no runs by itself. */
const STATUSES_THAT_RUN_NOTHING: ReadonlySet<string> = new Set(['draft', 'paused', 'archived']);

function nextRunOf(agent: AgentStatusSource): Date | null {
    if (agent.heartbeatPausedAt) return null;
    return agent.nextHeartbeatAt ?? null;
}

/**
 * AW-23 — composes the ONE payload the identity card paints from.
 *
 * FR-8 is the whole reason this service exists: the card must render
 * completely from a single request. A card that fans out to four
 * endpoints paints in four stages, and the stage where the status dot is
 * green but the reason line is still empty is precisely the "colour with
 * no sentence" this epic set out to abolish.
 *
 * Everything it composes is already stored. The status REASON is derived
 * per request by the pure resolver in `@ever-works/agent` — the same
 * function the batched roster read calls — which is what makes "the
 * compact card and the full card can never disagree" structural rather
 * than a promise.
 *
 * Every dependency below the agent itself is `@Optional()`: a card must
 * paint even where the escalation queue, the approval queue or the notes
 * store is not mounted. A missing input degrades one row, never the
 * response.
 */
@Injectable()
export class AgentIdentityService {
    private readonly logger = new Logger(AgentIdentityService.name);

    constructor(
        private readonly runs: AgentRunRepository,
        @Optional() private readonly escalations?: AgentEscalationRepository,
        @Optional() private readonly approvals?: AgentApprovalsService,
        // The memory-and-context-files work binds this; until it does the
        // Notes row renders its documented empty state. This epic adds no
        // second notes store — see `agent-notes-preview.port.ts`.
        @Optional()
        @Inject(AGENT_NOTES_PREVIEW)
        private readonly notes?: AgentNotesPreview,
        @Optional() private readonly tasks?: TaskRepository,
        @Optional() private readonly liveBlocks?: AgentLiveBlockService,
    ) {}

    /**
     * The status half, on its own — used by the batched roster read,
     * where nothing else on the card is needed.
     *
     * `heldCount` and `inFlightCount` are read per agent, so the batch
     * caller passes them in rather than paying for two extra queries per
     * card it is not going to render.
     */
    buildStatus(
        agent: AgentStatusSource,
        extras: {
            inFlightRun?: AgentRun | null;
            inFlightCount?: number;
            heldCount?: number;
            openDecisionCount?: number;
            lastFailedRunId?: string | null;
            liveBlock?: AgentLiveBlock | null;
        } = {},
    ): AgentStatusDto {
        const run = extras.inFlightRun ?? null;
        return buildAgentStatus(agent.id, {
            status: agent.status,
            haltReason: agent.haltReason ?? null,
            haltNote: agent.haltNote ?? null,
            haltedAt: agent.haltedAt ?? null,
            haltedRunId: agent.haltedRunId ?? null,
            haltRepeatCount: agent.haltRepeatCount ?? 0,
            // 🛑 A display name resolved through the facade the failing
            // call already went through. Never any part of a credential.
            haltSubjectLabel: agent.haltDetail?.subjectLabel ?? null,
            inFlightRunId: run?.id ?? null,
            inFlightActivity: run?.currentActivity ?? null,
            inFlightStartedAt: run?.startedAt ?? null,
            inFlightCount: extras.inFlightCount ?? (run ? 1 : 0),
            heldCount: extras.heldCount ?? 0,
            openDecisionCount: extras.openDecisionCount ?? 0,
            lastFailedRunId: extras.lastFailedRunId ?? null,
            consecutiveFailures: agent.errorCount ?? 0,
            nextHeartbeatAt: nextRunOf(agent),
            lastRunAt: agent.lastRunAt ?? null,
            liveBlock: extras.liveBlock ?? null,
        });
    }

    /**
     * The status of every agent on a roster page, from the same inputs the
     * full card uses, with one query per input for the whole page. Without
     * them a card on the list would read "Idle" or "Not started" while the
     * agent's own page reads "Working" or "Waiting on you".
     */
    async buildStatuses(userId: string, agents: AgentStatusSource[]): Promise<AgentStatusDto[]> {
        const undecided = agents.filter((agent) => !STATUSES_THAT_SAY_IT_ALL.has(agent.status));
        const ids = undecided.map((agent) => agent.id);
        const neverBeat = undecided.filter((agent) => !agent.lastRunAt).map((agent) => agent.id);
        const [inFlight, escalations, approvals, ended, liveBlocks] = await Promise.all([
            this.safe(() => this.runs.listInFlightForAgents(ids), new Map<string, AgentRun[]>()),
            this.countByAgent(() => this.escalations?.countOpenForAgents(ids, userId)),
            this.countByAgent(() => this.approvals?.countPendingForAgents(userId, ids)),
            this.safe(() => this.runs.findLatestEndedForAgents(neverBeat), null),
            this.liveBlocksOf(userId, undecided),
        ]);
        return agents.map((agent) => {
            const runs = inFlight.get(agent.id) ?? [];
            const lastRunAt = agent.lastRunAt ?? ended?.get(agent.id)?.finishedAt ?? null;
            const openDecisionCount =
                (escalations.get(agent.id) ?? 0) + (approvals.get(agent.id) ?? 0);
            return this.buildStatus(
                { ...agent, lastRunAt },
                {
                    inFlightRun: runs[0] ?? null,
                    inFlightCount: runs.length,
                    openDecisionCount,
                    liveBlock: liveBlocks.get(agent.id) ?? null,
                },
            );
        });
    }

    /** Everything the full card paints, in one round trip. */
    async build(agent: AgentDto): Promise<AgentIdentityDto> {
        const [inFlightRun, inFlightCount, held, openDecisionCount, notesPreview, liveBlocks] =
            await Promise.all([
                this.safe(() => this.runs.findNewestInFlightForAgent(agent.id), null),
                this.safe(() => this.runs.countInFlightForAgent(agent.id), 0),
                this.safe(
                    () => this.runs.listQueuedForAgent(agent.id, QUEUED_REASON_AGENT_PAUSED, 0),
                    { total: 0, items: [] as AgentRun[] },
                ),
                this.countOpenDecisions(agent),
                this.notesPreview(agent.id),
                this.liveBlocksOf(agent.userId, [agent]),
            ]);

        // Only asked for when the reason is going to need it — an agent
        // that is working has no failing run to link to.
        const lastFailedRunId =
            agent.haltedRunId ??
            (agent.errorCount > 0
                ? ((await this.safe(() => this.runs.findNewestFailedForAgent(agent.id), null))
                      ?.id ?? null)
                : null);

        const lastRunAt = agent.lastRunAt ?? (await this.lastEndedRunAt(agent.id));

        const status = this.buildStatus(
            { ...agent, lastRunAt },
            {
                inFlightRun,
                inFlightCount,
                heldCount: held.total,
                openDecisionCount,
                lastFailedRunId,
                liveBlock: liveBlocks.get(agent.id) ?? null,
            },
        );

        return {
            agent: {
                id: agent.id,
                name: agent.name,
                slug: agent.slug,
                title: agent.title ?? null,
                status: agent.status,
                avatarMode: agent.avatarMode,
                avatarIcon: agent.avatarIcon ?? null,
            },
            status,
            // P1 ships the SHAPE. The four-rung ladder, its defaults and
            // its drift count are the next phase; until then every agent
            // renders "Level not set" and nothing is promoted.
            level: { value: null, driftCount: 0, readiness: null },
            notesPreview,
            // The Personality file arrives with the voice phase; the row
            // renders its empty state until then.
            personalityPreview: null,
            workingOn:
                inFlightRun && inFlightRun.status === 'running'
                    ? {
                          runId: inFlightRun.id,
                          activity: inFlightRun.currentActivity ?? null,
                          startedAt: (inFlightRun.startedAt ?? inFlightRun.createdAt).toISOString(),
                      }
                    : null,
            nextRunAt: nextRunOf(agent)?.toISOString() ?? null,
        };
    }

    /** What is being held for this agent, in the order a Resume releases it. */
    async listHeld(agentId: string, limit = AGENT_HELD_WORK_PAGE_SIZE): Promise<AgentHeldWorkDto> {
        const held = await this.safe(
            () => this.runs.listQueuedForAgent(agentId, QUEUED_REASON_AGENT_PAUSED, limit),
            { total: 0, items: [] as AgentRun[] },
        );
        const titles = await this.heldTaskTitles(held.items);
        return {
            total: held.total,
            items: held.items.map((run) => toHeldItem(run, titles)),
        };
    }

    /**
     * `agents.lastRunAt` is the heartbeat's own last run: without this, an
     * agent that only works on assigned tasks would read "has never run".
     */
    private async lastEndedRunAt(agentId: string): Promise<Date | null> {
        const latest = await this.safe(() => this.runs.findLatestEndedForAgents([agentId]), null);
        return latest?.get(agentId)?.finishedAt ?? null;
    }

    /** A held run has no summary yet, so the list names it after its Task. */
    private async heldTaskTitles(runs: AgentRun[]): Promise<Map<string, string>> {
        const ownerId = runs[0]?.userId;
        const taskIds = runs.flatMap((run) => (run.taskId ? [run.taskId] : []));
        if (!this.tasks || !ownerId || taskIds.length === 0) return new Map();
        return this.safe(() => this.tasks!.findTitlesByIds(ownerId, taskIds), new Map());
    }

    /**
     * Open escalations plus pending approval proposals — the two things
     * that mean "this agent is waiting on a person" (FR-15).
     *
     * Either half being unavailable degrades the count, never the card.
     */
    private async countOpenDecisions(agent: AgentDto): Promise<number> {
        const [escalations, approvals] = await Promise.all([
            this.escalations
                ? this.safe(() => this.escalations!.countOpenForAgent(agent.id, agent.userId), 0)
                : Promise.resolve(0),
            this.approvals
                ? this.safe(() => this.approvals!.countPendingForAgent(agent.userId, agent.id), 0)
                : Promise.resolve(0),
        ]);
        return escalations + approvals;
    }

    /** A reached cap or a refused AI account, for the agents that could be running. */
    private async liveBlocksOf(
        userId: string,
        agents: readonly AgentStatusSource[],
    ): Promise<Map<string, AgentLiveBlock>> {
        const none = new Map<string, AgentLiveBlock>();
        const canRun = agents.filter((agent) => !STATUSES_THAT_RUN_NOTHING.has(agent.status));
        const ids = canRun.map((agent) => agent.id);
        const liveBlocks = this.liveBlocks;
        if (!liveBlocks || ids.length === 0) return none;
        return this.safe(() => liveBlocks.findForAgents(userId, ids), none);
    }

    private async countByAgent(
        read: () => Promise<Map<string, number>> | undefined,
    ): Promise<Map<string, number>> {
        const none = new Map<string, number>();
        return this.safe(async () => (await read()) ?? none, none);
    }

    private async notesPreview(agentId: string): Promise<string | null> {
        if (!this.notes) return null;
        return this.safe(() => this.notes!.previewForAgent(agentId), null);
    }

    /**
     * Read-side fail-SOFT, the deliberate opposite of the brake's
     * fail-closed. A failed read must never blank the card or invent a
     * state — it degrades one row to its empty value and says so in the
     * log.
     */
    private async safe<T>(read: () => Promise<T>, fallback: T): Promise<T> {
        try {
            return await read();
        } catch (err) {
            this.logger.warn(`Agent identity: a read failed and was degraded: ${err}`);
            return fallback;
        }
    }
}

/**
 * Which path the held work arrived on, from the run's own trigger kind.
 *
 * `title` is the run's summary, or its Task's title — never its error
 * message, and never a credential: a held run has not run, so it has neither.
 */
function toHeldItem(run: AgentRun, taskTitles: ReadonlyMap<string, string>): AgentHeldWorkItemDto {
    const kind: AgentHeldWorkItemDto['kind'] =
        run.triggerKind === 'chat' || run.triggerKind === 'conversation'
            ? 'chat'
            : run.triggerKind === 'task'
              ? 'task'
              : 'other';
    const taskTitle = run.taskId ? taskTitles.get(run.taskId) : undefined;
    const item: AgentHeldWorkItemDto = {
        runId: run.id,
        kind,
        title: run.summary ?? taskTitle ?? null,
        heldAt: run.createdAt.toISOString(),
    };
    if (run.taskId && taskTitle !== undefined) item.taskId = run.taskId;
    return item;
}
