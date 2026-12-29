import type { Messages } from 'next-intl';
import type { RunTaskResult } from '@/lib/api/tasks';

/**
 * APW-08 T12 (ACC-08-08) — a dispatch the platform REFUSED is answered 2xx, not as an error: the
 * Task exists and the request was valid, but no run row was written and nothing started
 * (`dispatched: false`, `parked: false`), with the reason as `code: sentence` — no isolated
 * runtime for an App Work (S15), an Agent that may not commit (FR-9), App changes paused with no
 * row to park in (T49). It must never read as "Run started", nor count as started.
 */
export function isRunRefused(run: Pick<RunTaskResult, 'dispatched' | 'parked'>): boolean {
    return !run.dispatched && !run.parked;
}

type RunRefusals = Messages['dashboard']['tasksPage']['runMenu']['refusals'];
type RunRefusalKey = Extract<keyof RunRefusals, string>;

/** The codes the API refuses a start with whose sentence never varies. */
const TRANSLATED_REFUSALS: ReadonlyMap<string, RunRefusalKey> = new Map([
    ['job-runtime-not-configured', 'jobRuntimeNotConfigured'],
    ['no-dispatcher', 'jobRuntimeNotConfigured'],
    ['agent-not-found', 'agentNotFound'],
    ['switch_off', 'appChangesPaused'],
    ['no_commit_permission', 'noCommitPermission'],
    ['noIsolatedRuntime', 'noIsolatedRuntime'],
    ['noEligibleNode', 'noEligibleMachine'],
    ['containmentDowngrade', 'containmentDowngrade'],
    ['mission_repo_agent_cannot_open_pull_requests', 'missionAgentCannotOpenPullRequests'],
    ['mission_repo_isolation_off', 'missionTaskIsolationOff'],
    ['mission_repo_agent_merge_allowed', 'missionAgentsMayMerge'],
    ['mission_repo_work_unreadable', 'missionWorkUnreadable'],
]);

/** The refusals whose own sentence says that nothing started. The others only name a rule or a state. */
const SAY_NOTHING_STARTED: ReadonlySet<RunRefusalKey> = new Set<RunRefusalKey>([
    'jobRuntimeNotConfigured',
    'agentNotFound',
    'missionAgentsMayMerge',
    'missionWorkUnreadable',
]);

export function saysNothingStarted(key: RunRefusalKey): boolean {
    return SAY_NOTHING_STARTED.has(key);
}

/** A refusal thrown while the run was handed over carries its own code behind this one. */
const DISPATCH_FAILED_PREFIX = /^dispatch-failed:\s*/;

/** The key of the refusal's sentence, or null when only the API's own words are known. */
export function runRefusalKey(error: string | null | undefined): RunRefusalKey | null {
    const reason = (error ?? '').trim().replace(DISPATCH_FAILED_PREFIX, '');
    const [code] = reason.split(':');
    return TRANSLATED_REFUSALS.get(code) ?? null;
}

const REFUSAL_PATTERN = /^[A-Za-z][\w-]*:\s+([\s\S]+)$/;

/**
 * The refusal's own sentence (the stable `code: ` prefix dropped), or a plain fallback. The
 * caller passes its translated fallback; the English default only serves callers with no catalogue.
 */
export function runRefusalText(
    error: string | null | undefined,
    fallback: string = 'The run did not start.',
): string {
    const match = REFUSAL_PATTERN.exec((error ?? '').trim());
    return match ? match[1].trim() : fallback;
}
