/**
 * Stable codes the API sends next to the message of a refused Task move or edit, in the same
 * body (`statusCode`, `error` and `message` stay as they were). A client shows its own text
 * for a code it knows and keeps the message for any other.
 */
export const TASK_REFUSAL_CODES = [
	/** The move to `in_progress` or `done` waits for the Task's open blockers. */
	'TASK_BLOCKERS_OPEN',
	/** The blocking Task asked for already waits for this one, directly or through others. */
	'TASK_BLOCK_CYCLE',
	/** No move leads from the Task's status to the one asked for. */
	'TASK_MOVE_NOT_ALLOWED',
	/** The caller sees the Task but is not its owner, an assignee, an approver or a reviewer. */
	'TASK_NOT_PERMITTED',
	/** The caller approves or rejects a Task nobody asked them to approve. */
	'TASK_APPROVAL_NOT_ASKED',
	/** The caller answers the review of a Task nobody asked them to review. */
	'TASK_REVIEW_NOT_ASKED',
	/** An approval, a rejection or a review of a Task that is not in review. */
	'TASK_NOT_IN_REVIEW',
	/** An Agent is asked to review again, and the Task has used all its automatic reviews. */
	'TASK_REVIEW_LIMIT_REACHED',
	/** An Agent is asked to review again what no Agent can review, for example a merged pull request. */
	'TASK_REVIEW_NOT_POSSIBLE',
	/** An Agent is asked to review again, and what it needs could not be read right now. */
	'TASK_REVIEW_TRY_LATER',
	/** The parent asked for is the Task itself or one of its sub-tasks. */
	'TASK_PARENT_CYCLE',
	/** The caller reads the Task but is neither its owner nor in the Work this part of it shows. */
	'TASK_PART_NEEDS_WORK',
	/** The caller may see the code changes, but has no account at the git provider that opens the repository. */
	'TASK_REPOSITORY_CLOSED'
] as const;

export type TaskRefusalCode = (typeof TASK_REFUSAL_CODES)[number];
