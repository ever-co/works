export type TaskActorType = 'user' | 'agent';
export type TaskRole = 'assignees' | 'reviewers' | 'approvers';
export type TaskApprovalDecision = 'approved' | 'rejected';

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
}

export interface TaskApprovingPerson extends TaskPerson {
    state: 'pending' | TaskApprovalDecision;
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
