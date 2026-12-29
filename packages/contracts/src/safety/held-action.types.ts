/**
 * AW-24 FR-21 to FR-29: an action the trust ladder stopped, kept with its exact content until a
 * person decides about it. Approving carries it out once, unchanged.
 */

/** The `payload.kind` of the decision about a kept action. */
export const HELD_TOOL_CALL_PROPOSAL_KIND = 'held-tool-call' as const;

/** The tools whose stopped call is kept: messages to the outside, and publishing. */
export const HELD_ACTION_TOOLS = ['sendEmail', 'notifyChannel', 'commitToRepo', 'openPullRequest'] as const;

export type HeldActionTool = (typeof HELD_ACTION_TOOLS)[number];

export function isHeldActionTool(name: unknown): name is HeldActionTool {
	return (HELD_ACTION_TOOLS as readonly unknown[]).includes(name);
}

/** `not_required`: the decision carries nothing out by itself, like every one before AW-24. */
export const PROPOSAL_EXECUTION_STATES = [
	'not_required',
	'pending',
	'executing',
	'executed',
	'failed',
	'expired',
	'discarded'
] as const;

export type ProposalExecutionState = (typeof PROPOSAL_EXECUTION_STATES)[number];

/**
 * Why an approved action was not done, when the platform itself stopped it. A refusal of the
 * receiving service is kept as its own sentence instead.
 */
export const HELD_ACTION_PROBLEMS = [
	/** The kept content no longer fits its fingerprint. */
	'contentChanged',
	/** This kind of work was switched off after the action was stopped. */
	'switchedOff',
	/** The workspace, the Agent or its Work is paused. */
	'paused',
	/** The Agent's inbox checks every message, so this one waits there as a decision of its own. */
	'checkedByInbox',
	/** The Agent was deleted. */
	'agentGone',
	/** The Agent may not use this tool any more. */
	'toolGone',
	/** The server stopped in the middle, so nobody knows how far it came. */
	'interrupted'
] as const;

export type HeldActionProblem = (typeof HELD_ACTION_PROBLEMS)[number];

export function isHeldActionProblem(code: unknown): code is HeldActionProblem {
	return (HELD_ACTION_PROBLEMS as readonly unknown[]).includes(code);
}

/** The `code` of the 409 an approval gets when something changed since the action was stopped. */
export const HELD_ACTION_CHANGED_CODE = 'held_action_changed' as const;

/** `branchMoved`: the branch has other commits than when the Agent wrote this. */
export const HELD_ACTION_CHANGES = ['branchMoved'] as const;

export type HeldActionChange = (typeof HELD_ACTION_CHANGES)[number];

/**
 * A change with its new state. The approval sends it back to confirm exactly that state, so a
 * second change in the meantime is asked about again.
 */
export function heldActionChange(change: HeldActionChange, state: string): string {
	return `${change}:${state}`;
}

export function heldActionChangeKind(staleReason: string | null | undefined): HeldActionChange | null {
	const kind = staleReason?.split(':')[0];
	return HELD_ACTION_CHANGES.find((change) => change === kind) ?? null;
}

/** Nobody answered for this long: the action is dropped. */
export const HELD_ACTION_DAYS = 14;

/** Its person is reminded once after this long. */
export const HELD_ACTION_REMINDER_DAYS = 7;
