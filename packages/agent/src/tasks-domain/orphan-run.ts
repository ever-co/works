/**
 * Shared handling for a queued AgentRun whose dispatch failed.
 *
 * Both agent fan-outs (task status transitions and @mentions in task chat) create the
 * AgentRun row first and enqueue the job second. When the enqueue fails, the row would
 * otherwise stay "queued" for ever, so the fan-out closes it with a reason the Activity
 * tab can show. Closing it is best effort: it must never turn into a second failure.
 */

/** The fan-outs only hold on to the id of the row they created. */
export type QueuedRunRef = { id: string };

/** The one repository method needed to close such a row. */
export interface DispatchFailureRecorder {
    markDispatchFailed(runId: string, reason: string): Promise<unknown>;
}

/** Text of a thrown value, for logs and for the reason stored on the run. */
export function describeError(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/**
 * Stores `reason` on `run` through `recorder`. A missing repository is a no-op; an error
 * from the repository is passed to `warn` and swallowed.
 */
export async function closeOrphanRun(
    recorder: DispatchFailureRecorder | null | undefined,
    run: QueuedRunRef,
    reason: string,
    warn: (message: string) => void,
): Promise<void> {
    if (!recorder) return;
    try {
        await recorder.markDispatchFailed(run.id, reason);
    } catch (cause) {
        warn(`AgentRun ${run.id} could not be marked dispatch-failed: ${cause}`);
    }
}
