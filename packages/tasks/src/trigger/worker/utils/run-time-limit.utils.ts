import { Logger } from '@nestjs/common';
import type { AgentRunExecuteResult } from '@ever-works/agent/agents';
import type { AgentRunRepository } from '@ever-works/agent/database';

const logger = new Logger('RunTimeLimit');

export interface TimedExecution {
    runs: Pick<AgentRunRepository, 'recordTimeLimit' | 'failAtTimeLimit'>;
    runId: string;
    /** When this job claimed the run, in milliseconds since 1970. */
    claimedAt: number;
    limitSeconds: number;
    /** The signal says that the limit is reached and nobody waits for the answer any more. */
    execute: (signal: AbortSignal) => Promise<AgentRunExecuteResult>;
}

/** The span a run may take, from the moment its job claimed it. */
type RunTimeSpan = Pick<TimedExecution, 'claimedAt' | 'limitSeconds'>;

export interface TimedExecutionResult {
    result: AgentRunExecuteResult;
    reachedLimit: boolean;
}

/**
 * Execute a claimed run for at most its time limit. The job runtime cannot do
 * this: its own maximum is one number for every Agent, and it ends the process
 * without a last word, so nobody would write why the run stopped.
 *
 * A run that had already ended when the limit came keeps its end, and its job
 * goes on. So does the job of a run whose end could not be written.
 */
export async function executeWithinTimeLimit(
    execution: TimedExecution,
): Promise<TimedExecutionResult> {
    await keepTimeLimit(execution);
    const remainingMs = remainingTimeMs(execution);
    const waiting = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const stopped = new Promise<TimedExecutionResult>((resolve) => {
        timer = setTimeout(async () => {
            const ended = await endAtTimeLimit(execution);
            if (!ended) return;
            resolve(stoppedResult(execution.runId));
            waiting.abort();
        }, remainingMs);
    });
    try {
        return await Promise.race([finished(execution, waiting.signal), stopped]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Whether a run has no time left to work on the Task again. Its row has already
 * ended by then, so nothing else stops it.
 */
export function hasUsedUpTimeLimit(span: RunTimeSpan): boolean {
    return remainingTimeMs(span) === 0;
}

function remainingTimeMs({ claimedAt, limitSeconds }: RunTimeSpan): number {
    const usedMs = Date.now() - claimedAt;
    return Math.max(0, limitSeconds * 1000 - usedMs);
}

async function finished(
    { execute }: TimedExecution,
    signal: AbortSignal,
): Promise<TimedExecutionResult> {
    const result = await execute(signal);
    return { result, reachedLimit: false };
}

function stoppedResult(runId: string): TimedExecutionResult {
    return { result: { runId, status: 'dispatch-failed' }, reachedLimit: true };
}

/** An API older than this worker does not know the column; the run then goes on without it. */
async function keepTimeLimit({ runs, runId, limitSeconds }: TimedExecution): Promise<void> {
    try {
        await runs.recordTimeLimit(runId, limitSeconds);
    } catch (err) {
        logger.warn(`Could not keep the time limit of run ${runId}: ${err}`);
    }
}

async function endAtTimeLimit({ runs, runId, limitSeconds }: TimedExecution): Promise<boolean> {
    try {
        return await runs.failAtTimeLimit(runId, limitSeconds);
    } catch (err) {
        logger.warn(`Could not stop run ${runId} at its time limit: ${err}`);
        return false;
    }
}
