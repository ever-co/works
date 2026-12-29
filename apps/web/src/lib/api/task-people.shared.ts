export type TaskActorType = 'user' | 'agent';
export type TaskRole = 'assignees' | 'reviewers' | 'approvers';
export type TaskApprovalDecision = 'approved' | 'rejected';

/** A reviewer's own answer: the work looks good, or what to change. */
export type TaskReviewAnswer =
    { state: 'approved' } | { state: 'requested-changes'; feedback: string };

/** A person or an Agent with a part in a Task. */
export interface TaskPerson {
    /** The id of the entry, which the remove routes take. */
    id: string;
    type: TaskActorType;
    /** The person's or the Agent's own id. */
    actorId: string;
    /** `null` when there is no name to show, or the account or Agent is gone. */
    name: string | null;
}

export interface TaskReviewingPerson extends TaskPerson {
    state: 'pending' | 'requested-changes' | 'approved';
    decidedAt?: string | null;
    /** What the reviewer asked to change. */
    feedback?: string | null;
}

/** Why an Agent gave no answer about the work it was asked to review. */
export type AgentReviewProblem =
    | 'agent-gone'
    | 'own-work'
    | 'no-runtime'
    | 'own-computer'
    | 'not-started'
    | 'run-failed'
    | 'stopped'
    | 'no-answer'
    | 'new-commit'
    | 'too-large'
    | 'unreadable-file'
    | 'no-changes'
    | 'no-pull-request'
    | 'pull-request-closed'
    | 'reviews-used-up'
    | 'switched-off'
    | 'not-readable';

/** The newest review of a Task by one Agent, or why it gets none. */
export interface TaskAgentLastReview {
    id: string;
    status: 'running' | 'answered' | 'not-run';
    reason: AgentReviewProblem | null;
    /** `null` when no review was started. */
    at: string | null;
    /** `limit` = the Task has used all its automatic reviews. */
    askAgain: 'yes' | 'limit' | 'no';
}

export interface TaskApprovingPerson extends TaskPerson {
    state: 'pending' | TaskApprovalDecision;
    lastReview?: TaskAgentLastReview | null;
}

/** `GET /api/tasks/:id/people`. */
export interface TaskPeople {
    assignees: TaskPerson[];
    reviewers: TaskReviewingPerson[];
    approvers: TaskApprovingPerson[];
}

/** Somebody who can be given a part in a Task. */
export interface TaskPersonToAdd {
    type: TaskActorType;
    id: string;
    name: string;
    /** Tells two people with the same name apart. */
    detail: string | null;
    /** The short name of a person who is shown by another one: a search finds them by both. */
    username?: string;
}
