import type { MemoryFactRecall } from '../services/memory-fact-recall.service';

/** Counts and ids only: the run log never repeats what a fact says. */
export function memoryFactRunLogRow(runId: string, recall: MemoryFactRecall) {
    const incomplete = recall.status === 'failed' || recall.matching === 'timeout';
    const level: 'WARN' | 'INFO' = incomplete ? 'WARN' : 'INFO';
    return {
        runId,
        level,
        step: 'memory-recall',
        message: describeMemoryFactRecall(recall),
        metadata: {
            source: 'facts',
            status: recall.status,
            matching: recall.matching,
            pinned: recall.pinnedCount,
            matched: recall.matchedCount,
            leftOut: recall.leftOutCount,
            approxTokens: recall.approxTokens,
            factIds: recall.factIds,
            ...(recall.reason ? { reason: recall.reason } : {}),
        },
    };
}

function describeMemoryFactRecall(recall: MemoryFactRecall): string {
    switch (recall.status) {
        case 'failed':
            return `Memory facts could not be read (run continues): ${recall.reason}.`;
        case 'empty':
            return 'Memory facts: none pinned and none matched, a note says so.';
        default:
            return `Memory facts added: ${recall.pinnedCount} pinned, ${recall.matchedCount} matched, ${recall.leftOutCount} left out (~${recall.approxTokens} tokens).`;
    }
}
