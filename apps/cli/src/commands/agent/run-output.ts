import chalk from 'chalk';
import {
    followRun,
    hasEnded,
    type AgentRun,
    type RunEntry,
    type RunWatcher,
} from '../../services/agent-runs';
import { webAddress } from '../../services/web-address';
import { oneLine, plainText } from '../../utils/plain-text';
import { toRefusal } from '../../utils/platform-command';
import { CommandRefusal } from '../../utils/script-command';

const WAITING_REASONS: Record<string, string> = {
    'concurrency-limit': 'as many runs as allowed are going on; it starts when one ends',
    'insufficient-credits': 'there are not enough credits; it starts when you add some',
    'agent-paused': 'the Agent is paused; it starts when you resume it',
    'work-paused': 'the Work is paused; it starts when you resume it',
    'work-budget': 'the budget of the Work is used up; it starts when that allows more again',
    'kill-switch': 'all work is stopped under Settings → Fleet; it starts when you clear that',
    'app-changes-paused': 'changes to apps are paused; it starts when they resume',
    'model-usage-limit': 'the usage limit of the model is reached; it goes on when that resets',
    'waiting-for-runner': 'none of your computers can take it now; it starts when one can',
};

/** Why a run has not started, or null when it only waits for its turn. */
export function describeWaiting(queuedReason: string | null | undefined): string | null {
    if (!queuedReason) {
        return null;
    }
    return WAITING_REASONS[queuedReason] ?? queuedReason;
}

export function formatMoney(cents: number, currency = 'usd'): string {
    const format = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency.toUpperCase(),
    });
    return format.format(cents / 100);
}

export function countRuns(count: number): string {
    if (count === 1) {
        return '1 run';
    }
    return `${count} runs`;
}

export function formatDuration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) {
        return `${hours}h ${minutes % 60}m`;
    }
    if (minutes > 0) {
        return `${minutes}m ${seconds % 60}s`;
    }
    return `${seconds}s`;
}

function printToolCall(entry: RunEntry): void {
    const input = oneLine(entry.argsPreview ?? '', 80);
    const line = `  · ${entry.toolName ?? 'tool'} ${input}`.trimEnd();
    if (entry.isError) {
        console.log(chalk.red(`${line} (failed)`));
        return;
    }
    console.log(chalk.gray(line));
}

function printEntry(entry: RunEntry): void {
    const text = plainText(entry.text ?? '').trim();
    switch (entry.kind) {
        case 'tool-call':
            printToolCall(entry);
            break;
        case 'user-message':
            console.log(chalk.cyan(`> ${text}`));
            break;
        case 'assistant-message':
            console.log(text);
            break;
        case 'marker':
            console.log(chalk.gray(text));
            break;
    }
}

/** What a run came to, in one line: `4m 12s · 3 files changed · $0.42`. */
export function describeRunTotals(run: AgentRun): string {
    const parts: string[] = [];
    if (run.durationMs !== null) {
        parts.push(formatDuration(run.durationMs));
    }
    if (run.changedFilesCount) {
        parts.push(`${run.changedFilesCount} files changed`);
    }
    if (run.costCents !== null) {
        parts.push(formatMoney(run.costCents));
    }
    return parts.join(' · ');
}

function describeState(run: AgentRun): string {
    const waiting = describeWaiting(run.queuedReason);
    if (run.status === 'queued' && waiting) {
        return `queued: ${waiting}`;
    }
    return run.status;
}

/** Prints every new line of the run, and its state each time that changes before the end. */
function createPrinter(): RunWatcher {
    let state = '';
    return {
        onEntry: printEntry,
        onRun(run: AgentRun) {
            const next = describeState(run);
            const isNews = next !== state && !hasEnded(run);
            if (isNews) {
                console.log(chalk.gray(`[${next}]`));
            }
            state = next;
        },
    };
}

const SILENT: RunWatcher = { onEntry: () => undefined, onRun: () => undefined };

/** Where a person reads the question an Agent stopped with. */
async function describeQuestion({ taskId }: AgentRun): Promise<string> {
    let filter = '--unread';
    if (taskId) {
        filter = `--task ${taskId}`;
    }
    const address = await webAddress('/inbox');
    return `See it with: works inbox list ${filter}, or open ${address}`;
}

/** The run did what it was started for. Everything else ends the command with exit code 1. */
async function requireSuccess(run: AgentRun): Promise<void> {
    const details = { run };
    if (run.awaitingInput) {
        const refusal = new CommandRefusal(
            'operation_failed',
            'The Agent stopped with a question for you.',
            details,
        );
        throw toRefusal(refusal, await describeQuestion(run));
    }
    if (run.status === 'failed') {
        const reason = run.errorMessage || 'The run failed.';
        throw new CommandRefusal('operation_failed', reason, details);
    }
    if (run.status === 'cancelled') {
        throw new CommandRefusal('operation_failed', 'The run was stopped.', details);
    }
}

export interface WatchOptions {
    json?: boolean;
    /** Minutes, as typed on the command line. */
    timeout?: string;
}

/** The minutes of `--timeout` in milliseconds, or null to wait until the end. */
export function readTimeout(timeout: string | undefined): number | null {
    if (timeout === undefined) {
        return null;
    }
    const minutes = Number(timeout);
    if (!Number.isFinite(minutes) || minutes <= 0) {
        throw new CommandRefusal('invalid', '--timeout must be a number of minutes, like 30.', {
            option: '--timeout',
        });
    }
    return minutes * 60_000;
}

/** Follows a run until it ends. Answers it when it went well and refuses otherwise. */
export async function watchRun(
    runId: string,
    options: WatchOptions,
    timeoutMs: number | null,
): Promise<AgentRun> {
    let watcher = SILENT;
    if (!options.json) {
        console.log(chalk.gray(`Following run ${runId}. Ctrl+C stops watching, not the run.`));
        watcher = createPrinter();
    }
    const run = await followRun(runId, watcher, timeoutMs);
    await requireSuccess(run);
    return run;
}

export function printFinishedRun(run: AgentRun): void {
    console.log(chalk.green('✓ The run is done'), chalk.gray(describeRunTotals(run)));
    if (run.summary) {
        console.log(plainText(run.summary));
    }
}
