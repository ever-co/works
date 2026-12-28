import { fleetRequest } from '../commands/fleet/fleet-client';
import { PatientReader } from './patient-read';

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

const PAGE_SIZE = 200;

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

/**
 * Reads a run until it ends and hands every new line to the watcher once. Stopping to watch
 * never stops the run.
 */
export async function followRun(
    runId: string,
    watcher: RunWatcher,
    timeoutMs: number | null = null,
): Promise<AgentRun> {
    let cursor: string | undefined;
    const reader = new PatientReader(
        () => readRun(runId, cursor),
        timeoutMs,
        'The run has not ended yet. It goes on without this command.',
        { runId },
    );
    while (true) {
        const detail = await reader.next();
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
        await reader.pause();
    }
}
