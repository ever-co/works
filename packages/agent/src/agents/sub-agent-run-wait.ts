import type { SubAgentDelegationRequest, SubAgentDelegationResult } from '@ever-works/contracts';
import type { AgentRun } from '../entities/agent-run.entity';
import type { StartedSubAgentRun } from './sub-agent-delegation.port';

const POLL_INTERVAL_MS = 2_000;
/** The longest wait when the request carries no `maxDurationMs`. */
const DEFAULT_TIMEOUT_MS = 10 * 60_000;

export interface SubAgentRunWait {
    readonly request: SubAgentDelegationRequest;
    readonly started: StartedSubAgentRun;
    readonly readRun: (runId: string) => Promise<AgentRun | null>;
    readonly sleep: (ms: number) => Promise<void>;
}

type Outcome = Pick<SubAgentDelegationResult, 'status' | 'summary' | 'output'>;

/**
 * Wait for the end of a child run.
 *
 * A queued run that never starts (the gate parked it, or the runtime is down) must
 * not hang the parent forever, so the wait is bounded and a timeout is reported as
 * `failed`, NOT as success with an empty output, which would let a parent build on
 * nothing.
 */
export async function awaitSubAgentRun(wait: SubAgentRunWait): Promise<SubAgentDelegationResult> {
    const outcome = await pollUntilEnded(wait);
    return {
        delegationId: wait.request.delegationId,
        status: outcome.status,
        summary: outcome.summary,
        output: outcome.output,
        childRunId: wait.started.runId,
        childAgentId: wait.started.childAgentId,
        artifacts: [{ label: 'task', ref: wait.started.taskId }],
    };
}

async function pollUntilEnded(wait: SubAgentRunWait): Promise<Outcome> {
    const budgetMs = wait.request.budget?.maxDurationMs ?? DEFAULT_TIMEOUT_MS;
    const deadline = Date.now() + budgetMs;

    while (Date.now() < deadline) {
        const run = await wait.readRun(wait.started.runId);
        if (!run) return failed('child run disappeared');
        const outcome = outcomeOf(run);
        if (outcome) return outcome;
        await wait.sleep(POLL_INTERVAL_MS);
    }
    return failed(`child run did not finish within ${budgetMs}ms`);
}

function outcomeOf(run: AgentRun): Outcome | null {
    if (run.status === 'completed') {
        return {
            status: 'completed',
            summary: run.summary ?? 'child run completed',
            output: run.summary ?? null,
        };
    }
    if (run.status === 'failed') return failed(run.errorMessage ?? 'child run failed');
    if (run.status === 'cancelled') return failed('child run was cancelled');
    return null;
}

function failed(summary: string): Outcome {
    return { status: 'failed', summary, output: null };
}
