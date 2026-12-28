import type { RunLedgerRow } from '@ever-works/contracts';
import type { WorkProposal } from '@/lib/api/work-proposals';
import { hasOpenRuns } from '@/components/runs/runs.shared';

/** What is going on now for one Mission: the runs of its Tasks and the Ideas being built. */
export interface MissionLiveRuns {
    runs: RunLedgerRow[];
    /** Every run going on, also the ones beyond the rows in `runs`. */
    runTotal: number;
    ideas: Pick<WorkProposal, 'id' | 'title' | 'status'>[];
    /** Other Ideas are queued or being built than the ones in `ideas`. */
    hasMoreIdeas: boolean;
}

/** A run waiting for an answer moves only when a person acts, so it is not a reason to ask again. */
export function isStillMoving(live: MissionLiveRuns): boolean {
    return live.ideas.length > 0 || hasOpenRuns(live.runs);
}

/** When the state a run is in now began: its start, its place in the queue, or its question. */
export function liveRunSince(
    run: Pick<RunLedgerRow, 'awaitingInput' | 'finishedAt' | 'startedAt' | 'createdAt'>,
): string {
    if (run.awaitingInput && run.finishedAt) return run.finishedAt;
    return run.startedAt ?? run.createdAt;
}

/** How long that is at `now`; a server clock ahead of the browser's reads as zero. */
export function liveRunElapsedMs(run: Parameters<typeof liveRunSince>[0], now: number): number {
    const since = new Date(liveRunSince(run)).getTime();
    return Math.max(0, now - since);
}
