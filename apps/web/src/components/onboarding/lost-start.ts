import { findStartedWorkAction } from '@/app/actions/onboarding/started-work';
import type { StartedWork } from './generation-console';

const ASK_AGAIN_MS = 3_000;
const SHORTEST_SEARCH_MS = 10_000;

/** Creating a Work takes up to this long. */
export const LONGEST_CREATION_MS = 60_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Looks for the Work of a start that ended without an answer. The server goes on when the gateway
 * gives up waiting or the connection drops, so the Work is often there a moment later. Sending the
 * start again could make a second one.
 *
 * A start that was lost after a long wait was being worked on: it gets twice that time to appear.
 */
export async function findLostStart(
    correlationId: string,
    waitedMs: number,
): Promise<StartedWork | null> {
    const searchUntil = Date.now() + Math.max(SHORTEST_SEARCH_MS, 2 * waitedMs);
    while (Date.now() < searchUntil) {
        await pause(ASK_AGAIN_MS);
        const work = await findStartedWorkAction(correlationId).catch(() => null);
        if (work) return work;
    }
    return null;
}
