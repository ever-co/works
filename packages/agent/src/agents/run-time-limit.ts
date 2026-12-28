import {
    effectiveRunTimeLimitSeconds,
    RUN_TIME_LIMIT_MARGIN_SECONDS,
    TASK_RUN_TIME_LIMIT_SECONDS,
    type AgentRunTimeLimitDefaults,
    type RunReceiptFailure,
    type RunTimeLimitSource,
} from '@ever-works/contracts';
import { config } from '../config';
import type { Agent } from '../entities/agent.entity';
import type { AgentRun } from '../entities/agent-run.entity';

const MARGIN_MS = RUN_TIME_LIMIT_MARGIN_SECONDS * 1000;

/** What a run of an Agent without its own limit gets on this deployment. */
export function runTimeLimitDefaults(): AgentRunTimeLimitDefaults {
    return {
        scheduledSeconds: config.agents.getMaxRunDurationSeconds(),
        taskSeconds: TASK_RUN_TIME_LIMIT_SECONDS,
    };
}

/**
 * From when a run that holds its Agent counts as lost. An Agent whose own limit
 * lets a run take longer than the deployment's stuck timeout keeps it for that
 * long: given back earlier, a second run would start beside the first.
 */
export function agentStuckAfterMs(agent: Pick<Agent, 'maxRunDurationSeconds'>): number {
    const stuckTimeoutMs = config.agents.getStuckTimeoutMinutes() * 60_000;
    const ownLimitMs = effectiveRunTimeLimitSeconds(agent.maxRunDurationSeconds, 0) * 1000;
    if (ownLimitMs === 0) return stuckTimeoutMs;
    return Math.max(stuckTimeoutMs, ownLimitMs + MARGIN_MS);
}

type TimedRun = Pick<AgentRun, 'startedAt' | 'effectiveTimeoutSeconds'>;

/** True while a started run is still inside its time limit and the margin after it. */
export function isWithinTimeLimit(run: TimedRun, now: number): boolean {
    const deadline = timeLimitDeadline(run);
    return deadline !== null && now < deadline;
}

/** True when a started run is past its time limit and the margin after it. */
export function isPastTimeLimit(run: TimedRun, now: number): boolean {
    const deadline = timeLimitDeadline(run);
    return deadline !== null && now >= deadline;
}

function timeLimitDeadline({ startedAt, effectiveTimeoutSeconds }: TimedRun): number | null {
    if (!startedAt || !effectiveTimeoutSeconds) return null;
    return new Date(startedAt).getTime() + effectiveTimeoutSeconds * 1000 + MARGIN_MS;
}

/** The receipt's account of a failed run; null when no reason was kept for it. */
export function runReceiptFailure(
    run: Pick<AgentRun, 'status' | 'failureCode' | 'effectiveTimeoutSeconds' | 'taskId'>,
    ownLimitSeconds: number | null | undefined,
): RunReceiptFailure | null {
    if (run.status !== 'failed' || !run.failureCode) return null;
    const effectiveTimeoutSeconds = run.effectiveTimeoutSeconds ?? null;
    if (effectiveTimeoutSeconds === null) {
        return {
            code: run.failureCode,
            effectiveTimeoutSeconds: null,
            timeoutSource: null,
            defaultTimeoutSeconds: null,
        };
    }
    const defaults = runTimeLimitDefaults();
    const defaultTimeoutSeconds = run.taskId ? defaults.taskSeconds : defaults.scheduledSeconds;
    return {
        code: run.failureCode,
        effectiveTimeoutSeconds,
        timeoutSource: sourceOf(effectiveTimeoutSeconds, defaultTimeoutSeconds, ownLimitSeconds),
        defaultTimeoutSeconds,
    };
}

/** A limit equal to the deployment's is the Agent's own only when the Agent still has it. */
function sourceOf(
    limitSeconds: number,
    defaultSeconds: number,
    ownLimitSeconds: number | null | undefined,
): RunTimeLimitSource {
    const isDeploymentsLimit = limitSeconds === defaultSeconds;
    if (!isDeploymentsLimit) return 'agent';
    return ownLimitSeconds === limitSeconds ? 'agent' : 'default';
}
