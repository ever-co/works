import type { Logger } from '@nestjs/common';
import type { OwnershipScope } from '../database/ownership-scope';
import type { AgentRunRepository } from '../database/repositories/agent-run.repository';
import type { AgentRunStatus } from '../entities/agent-run.entity';
import type { AgentRunCanceller } from './agent-run-canceller';
import type { RunDispatchGateService } from './run-dispatch-gate.service';

export interface StopAgentRunPorts {
    readonly runs: Pick<AgentRunRepository, 'cancel'>;
    /** Absent, the run ends in the database only; its worker finds out later. */
    readonly canceller?: AgentRunCanceller;
    readonly gate?: Pick<RunDispatchGateService, 'drainForWork'>;
    readonly logger: Pick<Logger, 'warn'>;
}

export interface StopAgentRunInput {
    readonly runId: string;
    /** Only a run of this person is stopped. */
    readonly userId: string;
    readonly scope?: OwnershipScope;
}

export interface StopAgentRunResult {
    readonly found: boolean;
    /** True when the run was still waiting or working, and is stopped now. */
    readonly wasOpen: boolean;
    readonly previousStatus?: AgentRunStatus;
}

/**
 * Stop one run the way its Cancel button does: in the database, at its worker,
 * and then its place goes to the next run that waits.
 *
 * The database comes first. The other order risks a stopped worker behind a run
 * that still reads `running`; this way the worst case is some wasted work, and
 * the worker can't bring the run back, because its own last write needs an open
 * run.
 */
export async function stopAgentRun(
    ports: StopAgentRunPorts,
    input: StopAgentRunInput,
): Promise<StopAgentRunResult> {
    const { runId, userId, scope } = input;
    const result = scope
        ? await ports.runs.cancel(runId, userId, scope)
        : await ports.runs.cancel(runId, userId);
    const previousStatus = result.previousStatus;
    const wasOpen = previousStatus === 'queued' || previousStatus === 'running';
    if (!result.found || !wasOpen) return { found: result.found, wasOpen: false, previousStatus };

    // Awaited: the port does not throw by contract, and the caller's answer is
    // the same every time.
    if (result.triggerRunId && ports.canceller) {
        const outcome = await ports.canceller.cancel(result.triggerRunId);
        if (outcome !== 'cancelled') {
            // Not an error, the run IS cancelled for the platform. Both ids are
            // logged, so a missing key can be told from a run that had just ended.
            ports.logger.warn(
                `AgentRun ${runId}: DB cancel committed but Trigger.dev cancel of ${result.triggerRunId} returned '${outcome}'.`,
            );
        }
    }
    if (result.workId && ports.gate) {
        void ports.gate.drainForWork(result.workId).catch(() => undefined);
    }
    return { found: true, wasOpen: true, previousStatus };
}
