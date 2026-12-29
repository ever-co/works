import type { RunFailureCode } from '@ever-works/contracts';

/** What is known about a run at the moment its failure is written. */
export interface RunFailureFacts {
    errorMessage: string | null | undefined;
    /** From its start to its failure; null when it never started. */
    ranForMs: number | null;
    /** The time limit it ran under; null when it had none. */
    timeLimitSeconds: number | null;
}

/**
 * The platform's own sentences and prefixes on a failed run. Only the start of
 * a message counts: everything after it can be text a model or a remote server
 * wrote.
 */
const CODE_OF_START: ReadonlyArray<readonly [start: string, code: RunFailureCode]> = [
    ['Budget exceeded', 'budget-stop'],
    ['Monthly budget cap reached', 'budget-stop'],
    ['Your account reached its monthly spending cap', 'budget-stop'],
    ['The spend of your account could not be read', 'budget-stop'],
    ['Insufficient credits', 'credits-exhausted'],
    ['app_work_tool_policy', 'guardrail-refusal'],
    ['stuck-timeout', 'swept-stale'],
    ['Lease expired', 'swept-stale'],
    ['The fleet node stopped reporting', 'swept-stale'],
    ['The server restarted while the Agent was working', 'swept-stale'],
    ['Workspace provisioning failed', 'tool-error'],
    ['Quality gate execution failed', 'tool-error'],
];

/** Words only an AI provider's own error has. */
const PROVIDER_WORDS = [
    'insufficient_quota',
    'exceeded your current quota',
    'invalid_api_key',
    'usage limit, retry after',
];

const TIME_LIMIT_WORDS = /time limit|maxduration/i;

/** The error text of a run that was stopped at its time limit. */
export function timeLimitReachedMessage(limitSeconds: number): string {
    return `The run reached its time limit of ${limitSeconds} seconds and was stopped.`;
}

/**
 * Why a run failed, sorted from its error text (AW-09 FR-37). `unknown`
 * whenever that text does not say. A text about time counts as the time limit
 * only when the run really had one and used it up: a request inside a run that
 * timed out is not the run's time limit.
 */
export function runFailureCodeOf(facts: RunFailureFacts): RunFailureCode {
    const message = facts.errorMessage?.trim() ?? '';
    if (usedUpItsTime(facts) && TIME_LIMIT_WORDS.test(message)) return 'timeout';
    const known = CODE_OF_START.find(([start]) => message.startsWith(start));
    if (known) return known[1];
    const lowerCased = message.toLowerCase();
    const namesProvider = PROVIDER_WORDS.some((words) => lowerCased.includes(words));
    return namesProvider ? 'provider-error' : 'unknown';
}

/**
 * Why a run failed when the call to its model threw. The budget and the
 * credits are checked in that same call and keep their own code.
 */
export function modelCallFailureCode(errorMessage: string): RunFailureCode {
    const code = runFailureCodeOf({ errorMessage, ranForMs: null, timeLimitSeconds: null });
    return code === 'unknown' ? 'provider-error' : code;
}

function usedUpItsTime({ ranForMs, timeLimitSeconds }: RunFailureFacts): boolean {
    if (ranForMs === null || timeLimitSeconds === null) return false;
    return ranForMs >= timeLimitSeconds * 1000;
}
