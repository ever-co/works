import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { config } from '../config';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import {
    CREDITS_ADDED_EVENT,
    type CreditsAddedEvent,
} from '../subscriptions/credits/credits-added.event';
import { RunDispatchGateService } from './run-dispatch-gate.service';

/**
 * Starts the next waiting run when something it waits for happens: any run of
 * its Work or its account ends, or its person gets credits.
 *
 * It listens to the terminal event because a run takes a place whatever started
 * it, and an answer in a chat, a Conversation or a heartbeat has no other code
 * that gives the place on. Nothing here is awaited by the write that raised the
 * event, and nothing throws. Looking twice for the same place is harmless: every
 * start is admitted again, and only one caller can claim a run.
 */
@Injectable()
export class WaitingRunsListener {
    private readonly logger = new Logger(WaitingRunsListener.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly gate: RunDispatchGateService,
    ) {}

    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    handleRunTerminal(event: AgentRunTerminalEvent): void {
        void this.startNextAfter(event);
    }

    @OnEvent(CREDITS_ADDED_EVENT, { suppressErrors: true })
    handleCreditsAdded(event: CreditsAddedEvent): void {
        void this.startWhatWaitedForCredits(event);
    }

    async startNextAfter(event: AgentRunTerminalEvent): Promise<void> {
        const tookNoPlace = Boolean(event.queuedReason);
        if (tookNoPlace) return;
        try {
            const ended = await this.runs.findById(event.runId);
            if (!ended || wasRefusedByTheJobRuntime(ended)) return;
            await this.startNext(ended);
        } catch (error) {
            this.logger.warn(`No run could be started after run ${event.runId}: ${error}`);
        }
    }

    async startWhatWaitedForCredits(event: CreditsAddedEvent): Promise<void> {
        if (!config.billing.credits.isEnforcementEnabled()) return;
        try {
            await this.gate.promoteParkedForCredits(event.userId);
        } catch (error) {
            this.logger.warn(`Runs that waited for credits could not be started: ${error}`);
        }
    }

    /**
     * One start for one end: in the Work, else in the Organization, else among
     * the person's own runs, which are counted together with the ones in an
     * Organization.
     */
    private async startNext(ended: AgentRun): Promise<void> {
        if (ended.workId) {
            const inWork = await this.gate.drainForWork(ended.workId);
            if (inWork.dispatched) return;
        }
        if (ended.organizationId) {
            const inOrganization = await this.gate.drainForAccount({
                organizationId: ended.organizationId,
            });
            if (inOrganization.dispatched) return;
        }
        await this.gate.drainForAccount({ personalUserId: ended.userId });
    }
}

/**
 * The job runtime took no job for this run. It takes none for the next one
 * either, so starting that one would fail the whole queue run by run.
 */
function wasRefusedByTheJobRuntime(run: AgentRun): boolean {
    return run.status === 'failed' && !run.startedAt;
}
