import type { TaskActorType } from '../entities/task.entity';
import type { TaskApprovalState, TaskApprover } from '../entities/task-approver.entity';
import type { TaskAssignee } from '../entities/task-assignee.entity';
import type { TaskReviewer, TaskReviewState } from '../entities/task-reviewer.entity';
import type { ChatAuthorNames } from './task-chat-author-names';

/** What an approver answers with. */
export type TaskApprovalDecision = Exclude<TaskApprovalState, 'pending'>;

/** A person or an Agent with a part in a Task. */
export interface TaskPerson {
    /** The id of the assignee, reviewer or approver entry, which the remove routes take. */
    id: string;
    type: TaskActorType;
    /** The person's or the Agent's own id. */
    actorId: string;
    /** `null` when there is no name to show, or the account or Agent no longer exists. */
    name: string | null;
}

export interface TaskReviewingPerson extends TaskPerson {
    state: TaskReviewState;
    decidedAt: Date | null;
}

export interface TaskApprovingPerson extends TaskPerson {
    state: TaskApprovalState;
    decidedAt: Date | null;
}

export interface TaskPeople {
    assignees: TaskPerson[];
    reviewers: TaskReviewingPerson[];
    approvers: TaskApprovingPerson[];
}

async function personOf(
    entry: { id: string; type: TaskActorType; actorId: string },
    names: ChatAuthorNames,
): Promise<TaskPerson> {
    const name = await names.nameOf(entry.type, entry.actorId);
    return { ...entry, name: name ?? null };
}

export async function assigneePerson(
    row: TaskAssignee,
    names: ChatAuthorNames,
): Promise<TaskPerson> {
    return personOf({ id: row.id, type: row.assigneeType, actorId: row.assigneeId }, names);
}

export async function reviewerPerson(
    row: TaskReviewer,
    names: ChatAuthorNames,
): Promise<TaskReviewingPerson> {
    const person = await personOf(
        { id: row.id, type: row.reviewerType, actorId: row.reviewerId },
        names,
    );
    return { ...person, state: row.reviewState, decidedAt: row.reviewedAt ?? null };
}

export async function approverPerson(
    row: TaskApprover,
    names: ChatAuthorNames,
): Promise<TaskApprovingPerson> {
    const person = await personOf(
        { id: row.id, type: row.approverType, actorId: row.approverId },
        names,
    );
    return { ...person, state: row.approvalState, decidedAt: row.approvedAt ?? null };
}

/** The approver entry of one person, never an Agent's that carries the same id. */
export function ownApproverRow(
    rows: readonly TaskApprover[],
    userId: string,
): TaskApprover | undefined {
    return rows.find((row) => row.approverType === 'user' && row.approverId === userId);
}

/** The people a Task in review still waits for: everyone asked who has not approved. */
export function waitingApproverUserIds(rows: readonly TaskApprover[]): string[] {
    return rows
        .filter((row) => row.approverType === 'user' && row.approvalState !== 'approved')
        .map((row) => row.approverId);
}
