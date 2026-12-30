/** Why the last check of a Goal's number failed. The page has a sentence for each. */
export const GOAL_CHECK_PROBLEMS = [
	/** The source answered that the key is wrong, expired or not allowed to read this. */
	'keyRefused',
	/** The source is down, too slow, or its address does not answer. */
	'notReachable',
	/** The source answered, and the number is not in the answer. */
	'numberMissing',
	/** The spending limit stopped the read before the source was asked. */
	'capReached',
	/** The source is switched off or not installed, or the Work it counts for is gone. */
	'notConnected',
	/** A setting of the source is empty or wrong. */
	'settingsMissing',
	/** Everything else. The text of the error stays in the server's log. */
	'noAnswer'
] as const;

export type GoalCheckProblem = (typeof GOAL_CHECK_PROBLEMS)[number];

export function isGoalCheckProblem(code: unknown): code is GoalCheckProblem {
	return (GOAL_CHECK_PROBLEMS as readonly unknown[]).includes(code);
}
