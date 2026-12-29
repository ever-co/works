import { Injectable } from '@nestjs/common';
import {
    awaitSubAgentRun,
    type SubAgentDelegationRunner,
    type SubAgentDelegationStarter,
} from '@ever-works/agent/agents';
import { AgentRunRepository } from '@ever-works/agent/database';
import type { SubAgentDelegationRequest, SubAgentDelegationResult } from '@ever-works/contracts';
import { createRemoteProxy } from '../remote-proxy';
import { TriggerInternalApiClient } from './trigger-internal-api.client';

/**
 * Runs an Agent step of a saved workflow from the worker.
 *
 * The API starts the child run in one short call. The wait, which may take minutes,
 * reads the row of the run from the database that both share.
 */
@Injectable()
export class WorkflowStepDelegationRunner implements SubAgentDelegationRunner {
    private readonly starter: SubAgentDelegationStarter;

    constructor(
        apiClient: TriggerInternalApiClient,
        private readonly runs: AgentRunRepository,
    ) {
        this.starter = createRemoteProxy(apiClient, 'SubAgentDelegationStarter');
    }

    async run(request: SubAgentDelegationRequest): Promise<SubAgentDelegationResult> {
        const answer = await this.starter.start(request);
        if ('ended' in answer) return answer.ended;
        return awaitSubAgentRun({
            request,
            started: answer.started,
            readRun: (runId) => this.runs.findById(runId),
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
    }
}
