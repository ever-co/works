import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AGENT_RUN_CANCELLER, type AgentRunCanceller } from '../agents/agent-run-canceller';
import { RunDispatchGateService } from '../agents/run-dispatch-gate.service';
import { stopAgentRun } from '../agents/stop-agent-run';
import type { OwnershipScope } from '../database/ownership-scope';
import { AgentRepository } from '../database/repositories/agent.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { AgentRun } from '../entities/agent-run.entity';

/**
 * Which runs of a Task end with its cancellation: only those that wait and
 * never started, or also the ones that work on it.
 */
export const TASK_STOP_RUNS = ['waiting', 'all'] as const;
export type TaskStopRuns = (typeof TASK_STOP_RUNS)[number];

/** Written on a waiting run that was taken out of the queue with its Task. */
export const RUN_OF_CANCELLED_TASK_NOTE = 'The Task was cancelled.';

export interface LiveTaskRun {
    id: string;
    agentId: string;
    agentName: string;
}

export interface StoppedTaskRuns {
    stoppedRuns: number;
    /** The runs that still work on the Task. */
    liveRuns: LiveTaskRun[];
}

/**
 * Ends the runs of a Task that was just cancelled.
 *
 * An answer in the Task's chat goes on: somebody asked a question. So does a
 * run that belongs to another person.
 */
@Injectable()
export class TaskRunStopService {
    private readonly logger = new Logger(TaskRunStopService.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly agents: AgentRepository,
        @Optional()
        @Inject(AGENT_RUN_CANCELLER)
        private readonly canceller?: AgentRunCanceller,
        @Optional() private readonly gate?: RunDispatchGateService,
    ) {}

    /** Never throws: the Task is cancelled already when this is asked. */
    async stopRunsOf(
        taskId: string,
        userId: string,
        which: TaskStopRuns,
        scope?: OwnershipScope,
    ): Promise<StoppedTaskRuns> {
        try {
            const open = await this.runs.findOpenForTask(taskId, userId);
            const onTheTask = open.filter((run) => run.triggerKind !== 'chat');
            return await this.stop(onTheTask, userId, which, scope);
        } catch (error) {
            this.logger.warn(`Runs of the cancelled Task ${taskId} could not be read: ${error}`);
            return { stoppedRuns: 0, liveRuns: [] };
        }
    }

    /** Waiting runs first: the end of a working one would start the next of them. */
    private async stop(
        runs: readonly AgentRun[],
        userId: string,
        which: TaskStopRuns,
        scope?: OwnershipScope,
    ): Promise<StoppedTaskRuns> {
        const working: AgentRun[] = [];
        let stoppedRuns = 0;
        for (const run of runs) {
            if (await this.takeOutOfTheQueue(run)) stoppedRuns += 1;
            else working.push(run);
        }
        if (which === 'waiting') {
            return { stoppedRuns, liveRuns: await this.withNames(working) };
        }
        const notStopped: AgentRun[] = [];
        for (const run of working) {
            const answer = await this.stopWorking(run, userId, scope);
            if (answer === 'stopped') stoppedRuns += 1;
            if (answer === 'failed') notStopped.push(run);
        }
        return { stoppedRuns, liveRuns: await this.withNames(notStopped) };
    }

    private async takeOutOfTheQueue(run: AgentRun): Promise<boolean> {
        if (run.status !== 'queued' || !run.queuedReason) return false;
        try {
            return await this.runs.cancelParked(
                run.id,
                run.queuedReason,
                RUN_OF_CANCELLED_TASK_NOTE,
            );
        } catch (error) {
            this.logger.warn(`Waiting run ${run.id} could not be ended: ${error}`);
            return false;
        }
    }

    private async stopWorking(
        run: AgentRun,
        userId: string,
        scope?: OwnershipScope,
    ): Promise<'stopped' | 'over' | 'failed'> {
        try {
            const result = await stopAgentRun(
                {
                    runs: this.runs,
                    canceller: this.canceller,
                    gate: this.gate,
                    logger: this.logger,
                },
                { runId: run.id, userId, scope },
            );
            if (!result.found) return 'failed';
            return result.wasOpen ? 'stopped' : 'over';
        } catch (error) {
            this.logger.warn(`Run ${run.id} could not be stopped: ${error}`);
            return 'failed';
        }
    }

    private async withNames(runs: readonly AgentRun[]): Promise<LiveTaskRun[]> {
        if (runs.length === 0) return [];
        const agents = await this.agents.findNamesByIds(runs.map((run) => run.agentId));
        const names = new Map(agents.map((agent) => [agent.id, agent.name]));
        return runs.map((run) => ({
            id: run.id,
            agentId: run.agentId,
            agentName: names.get(run.agentId) ?? '',
        }));
    }
}
