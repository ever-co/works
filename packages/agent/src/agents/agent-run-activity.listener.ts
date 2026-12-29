import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { runActivityKey } from '../activity-log/run-activity-key';
import {
    AGENT_RUN_STARTED_EVENT,
    type AgentRunStartedEvent,
} from '../database/agent-run-started.event';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import { AgentRepository } from '../database/repositories/agent.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import {
    earliestEntryOf,
    runActivityEntry,
    runEndOf,
    scheduledRunEndEntry,
} from './agent-run-activity';

/** How a scheduled run ends that gave way to a later one before it began. */
const SUPERSEDED = 'superseded:';

/** Where `runnerKind` says that a person's own computer has the run. */
const OWN_COMPUTER = 'fleet-';

function gaveWay(run: AgentRun): boolean {
    return !run.startedAt && Boolean(run.errorMessage?.startsWith(SUPERSEDED));
}

/**
 * Writes the activity records of a run from its own row, wherever it ran.
 *
 * How it ended comes from here for every run: one in the cloud, one on a
 * person's own computer, one that was cancelled with its Task and one the
 * sweeper ended. That a run STARTED comes from here only for a person's own
 * computer: `AgentRunService` says it for a run in the cloud, once the budget
 * let it through.
 *
 * Awaited by the terminal write, so a route that cancelled a run finds this
 * record and adds to it instead of writing a second one.
 */
@Injectable()
export class AgentRunActivityListener {
    private readonly logger = new Logger(AgentRunActivityListener.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly agents: AgentRepository,
        @Optional() private readonly activityLog?: ActivityLogService,
    ) {}

    @OnEvent(AGENT_RUN_STARTED_EVENT, { suppressErrors: true })
    async handleRunStarted(event: AgentRunStartedEvent): Promise<void> {
        try {
            await this.writeStart(event.runId);
        } catch (error) {
            this.logger.warn(`Run ${event.runId}: its start was not logged: ${error}`);
        }
    }

    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    async handleRunTerminal(event: AgentRunTerminalEvent): Promise<void> {
        try {
            await this.writeEnd(event.runId);
        } catch (error) {
            this.logger.warn(`Run ${event.runId}: its end was not logged: ${error}`);
        }
    }

    private async writeStart(runId: string): Promise<void> {
        if (!this.activityLog) return;
        const run = await this.runs.findById(runId);
        if (!run?.runnerKind?.startsWith(OWN_COMPUTER)) return;
        const agent = await this.agents.findById(run.agentId);
        if (!agent) return;
        const entry = {
            ...runActivityEntry(agent, run, 'started'),
            ingestEventId: runActivityKey(run.id, 'started'),
        };
        await this.activityLog.logOnce(entry, earliestEntryOf(run));
    }

    private async writeEnd(runId: string): Promise<void> {
        if (!this.activityLog) return;
        const run = await this.runs.findById(runId);
        const end = run ? runEndOf(run) : null;
        if (!run || !end || gaveWay(run)) return;
        const agent = await this.agents.findById(run.agentId);
        if (!agent) return;
        const isScheduledResult = run.triggerKind === 'heartbeat' && end !== 'stopped';
        const failure = end === 'failed' ? { errorMessage: run.errorMessage } : {};
        const entry = isScheduledResult
            ? scheduledRunEndEntry(agent, run, end)
            : runActivityEntry(agent, run, end, failure);
        await this.activityLog.logRunEnd(run.id, entry, earliestEntryOf(run));
    }
}
