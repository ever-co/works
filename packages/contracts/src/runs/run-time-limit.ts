/**
 * The time limit of an Agent run (AW-09 FR-40 to FR-42): the Agent's own, or
 * the deployment's. One rule for the job that enforces it, the API that
 * answers it and the dashboard that shows it.
 */

import {
	AGENT_RUN_TIME_LIMIT_MAX_SECONDS,
	AGENT_RUN_TIME_LIMIT_MIN_SECONDS,
	AGENT_RUN_TIME_LIMIT_STEPS_SECONDS
} from './run-ledger.types.js';

/** What a Task run gets when its Agent has no limit of its own. */
export const TASK_RUN_TIME_LIMIT_SECONDS = 3_600;

/**
 * What a job gets on top of the longest time limit: starting up, and closing a
 * run that reached its limit.
 */
export const RUN_TIME_LIMIT_MARGIN_SECONDS = 300;

/** The limit a run gets: the Agent's own when it has one, else `defaultSeconds`. */
export function effectiveRunTimeLimitSeconds(ownSeconds: number | null | undefined, defaultSeconds: number): number {
	const hasOwnLimit = typeof ownSeconds === 'number' && Number.isFinite(ownSeconds);
	if (!hasOwnLimit) return defaultSeconds;
	const atLeastTheShortest = Math.max(ownSeconds, AGENT_RUN_TIME_LIMIT_MIN_SECONDS);
	return Math.min(atLeastTheShortest, AGENT_RUN_TIME_LIMIT_MAX_SECONDS);
}

/** How long the job of a run may take, so that no limit an Agent can have is cut short by it. */
export function runJobMaxDurationSeconds(defaultSeconds: number): number {
	const longestLimit = Math.max(defaultSeconds, AGENT_RUN_TIME_LIMIT_MAX_SECONDS);
	return longestLimit + RUN_TIME_LIMIT_MARGIN_SECONDS;
}

/** The next step above a limit; null at the longest one. */
export function nextRunTimeLimitStepSeconds(currentSeconds: number): number | null {
	const next = AGENT_RUN_TIME_LIMIT_STEPS_SECONDS.find((step) => step > currentSeconds);
	return next ?? null;
}
