import { withinLimit } from './run-budget-stop';

/**
 * How to end each run of this process when somebody cancels it, by the id of
 * its job. The worker calls the cancel hook of a job in the process that runs
 * the job, and ends that process once the hook is done, or after 30 seconds.
 */
const endings = new Map<string, () => Promise<void>>();

/** Leaves the worker a few of its 30 seconds to send its own records. */
const CANCEL_LIMIT_MS = 25_000;

/** What to do when the job is cancelled from now on; null for nothing any more. */
export function whenCancelled(jobId: string | undefined, end: (() => Promise<void>) | null): void {
    if (!jobId) return;
    if (end) endings.set(jobId, end);
    else endings.delete(jobId);
}

/** End a cancelled run while its process is still there. Never throws. */
export async function endCancelledRun(jobId: string): Promise<void> {
    const end = endings.get(jobId);
    if (!end) return;
    try {
        await withinLimit(end(), CANCEL_LIMIT_MS);
    } catch {
        // Work that takes longer to save is still saved by the API, without a word in the thread.
    }
}
