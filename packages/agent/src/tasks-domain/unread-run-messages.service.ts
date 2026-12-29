import { FLEET_BYO_MODEL_PLUGIN_ID_PREFIX } from '@ever-works/contracts';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import { RUN_STEERING_PORT, type RunSteeringPort } from './run-steering-port';
import { isAgentReviewRunScope } from './task-agent-review';

/**
 * A run on a person's own computer reads what it was started with there and
 * never empties the list, so nothing can be told from it.
 */
function hasUnreadMessages(run: AgentRun): boolean {
    const ranOnOwnComputer = run.runnerKind?.startsWith(FLEET_BYO_MODEL_PLUGIN_ID_PREFIX) === true;
    if (ranOnOwnComputer) return false;
    return (run.pendingInput?.length ?? 0) > 0;
}

/** Somebody stopped the run, or it waits for a decision: a person starts the next one. */
function isLeftToAPerson(run: AgentRun): boolean {
    return run.interruptRequested === true || run.awaitingInput === true;
}

/**
 * A run stays open while its checks run and its pull request is opened, but its
 * Agent reads nothing any more. A message written to it in that time was accepted
 * for this run, so the next run starts with it.
 */
@Injectable()
export class UnreadRunMessagesService {
    private readonly logger = new Logger(UnreadRunMessagesService.name);

    constructor(
        private readonly runs: AgentRunRepository,
        @Optional()
        @Inject(RUN_STEERING_PORT)
        private readonly steering?: RunSteeringPort,
    ) {}

    /** Never throws: the run is over, whatever comes of its messages. */
    async passOn(runId: string): Promise<void> {
        if (!this.steering?.resumeRun) return;
        try {
            const run = await this.runs.findById(runId);
            if (!run || !this.isOwedANextRun(run)) return;
            await this.steering.resumeRun({
                runId: run.id,
                userId: run.userId,
                allowCompleted: true,
            });
            // A job delivered twice ends its run twice.
            await this.runs.seedResumeContext(run.id, { pendingInput: null });
        } catch (error) {
            this.logger.warn(`Run ${runId} ended with unread messages, no run read them: ${error}`);
        }
    }

    private isOwedANextRun(run: AgentRun): boolean {
        if (run.status !== 'completed' || isLeftToAPerson(run)) return false;
        return hasUnreadMessages(run) && !isAgentReviewRunScope(run.delegationScope);
    }
}
