import { isAxiosError } from 'axios';
import { fleetRequest } from '../commands/fleet/fleet-client';
import { refusedStatus } from '../utils/platform-command';
import { CommandRefusal } from '../utils/script-command';
import { wait } from '../utils/wait';

/** One run of an Agent, as `GET /agents/runs/:runId/detail` describes it. */
export interface AgentRun {
    id: string;
    agentId: string;
    status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
    triggerKind: string;
    taskId: string | null;
    workId: string | null;
    /** The Agent asked a person something. The run itself may have ended. */
    awaitingInput: boolean;
    queuedReason: string | null;
    attentionReason: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    durationMs: number | null;
    summary: string | null;
    errorMessage: string | null;
    currentActivity: string | null;
    totalTokens: number | null;
    changedFilesCount: number | null;
    costCents: number | null;
    createdAt: string;
}

/** One line of what happened in a run. */
export interface RunEntry {
    id: string;
    kind: 'assistant-message' | 'user-message' | 'tool-call' | 'marker';
    createdAt: string;
    cursor: string;
    text: string | null;
    toolName: string | null;
    argsPreview: string | null;
    durationMs: number | null;
    isError: boolean;
}

interface RunDetail {
    run: AgentRun;
    timeline: { entries: RunEntry[]; nextCursor: string | null };
}

export interface RunWatcher {
    onEntry(entry: RunEntry): void;
    onRun(run: AgentRun): void;
}

const POLL_INTERVAL = 3000;
const PAGE_SIZE = 200;
/** About a minute without an answer, enough for the platform to restart. */
const MAX_MISSED_READS = 20;

async function readRun(runId: string, cursor: string | undefined): Promise<RunDetail> {
    return fleetRequest<RunDetail>({
        method: 'GET',
        path: `/agents/runs/${runId}/detail`,
        query: { cursor, limit: PAGE_SIZE },
    });
}

export async function loadRun(runId: string): Promise<AgentRun> {
    const { run } = await readRun(runId, undefined);
    return run;
}

export function hasEnded(run: AgentRun): boolean {
    return run.status !== 'queued' && run.status !== 'running';
}

/** A refusal is final; no answer, a busy platform and a restarting one are worth another try. */
function isWorthAnotherTry(error: unknown): boolean {
    const status = refusedStatus(error);
    if (status === null) {
        return isAxiosError(error);
    }
    return status === 429 || status >= 500;
}

/**
 * Reads a run until it ends and hands every new line to the watcher once. Stopping to watch
 * never stops the run.
 */
export async function followRun(
    runId: string,
    watcher: RunWatcher,
    timeoutMs: number | null = null,
): Promise<AgentRun> {
    const startedAt = Date.now();
    let cursor: string | undefined;
    let missedReads = 0;
    while (true) {
        let detail: RunDetail | null = null;
        try {
            detail = await readRun(runId, cursor);
            missedReads = 0;
        } catch (error) {
            missedReads += 1;
            if (missedReads > MAX_MISSED_READS || !isWorthAnotherTry(error)) {
                throw error;
            }
        }

        if (detail) {
            const { run, timeline } = detail;
            watcher.onRun(run);
            for (const entry of timeline.entries) {
                watcher.onEntry(entry);
                cursor = entry.cursor;
            }
            if (timeline.nextCursor) {
                continue;
            }
            if (hasEnded(run)) {
                return run;
            }
        }

        const isTooLate = timeoutMs !== null && Date.now() - startedAt >= timeoutMs;
        if (isTooLate) {
            throw new CommandRefusal(
                'timeout',
                'The run has not ended yet. It goes on without this command.',
                { runId },
            );
        }
        await wait(POLL_INTERVAL);
    }
}
