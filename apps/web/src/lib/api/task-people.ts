import 'server-only';
import { serverFetch, serverMutation } from './server-api';
import type {
    TaskActorType,
    TaskApprovalDecision,
    TaskApprovingPerson,
    TaskPeople,
    TaskReviewAnswer,
    TaskReviewingPerson,
    TaskRole,
} from './task-people.shared';
import type { OrgUser } from './teams';

function bodyFor(role: TaskRole, type: TaskActorType, id: string): Record<string, string> {
    switch (role) {
        case 'assignees':
            return { assigneeType: type, assigneeId: id };
        case 'reviewers':
            return { reviewerType: type, reviewerId: id };
        case 'approvers':
            return { approverType: type, approverId: id };
    }
}

export const taskPeopleAPI = {
    async list(taskId: string) {
        return serverFetch<TaskPeople>(`/tasks/${taskId}/people`, { method: 'GET' });
    },

    async add(taskId: string, role: TaskRole, type: TaskActorType, id: string) {
        return serverMutation({
            endpoint: `/tasks/${taskId}/${role}`,
            data: bodyFor(role, type, id),
            method: 'POST',
            wrapInData: false,
        });
    },

    async remove(taskId: string, role: TaskRole, entryId: string) {
        return serverMutation({
            endpoint: `/tasks/${taskId}/${role}/${entryId}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    /** The signed-in person's own answer to the approval they were asked for. */
    async decide(taskId: string, decision: TaskApprovalDecision) {
        return serverMutation<TaskApprovingPerson>({
            endpoint: `/tasks/${taskId}/approval`,
            data: { decision },
            method: 'POST',
            wrapInData: false,
        });
    },

    /** The signed-in person's own answer to the review they were asked for. */
    async answerReview(taskId: string, answer: TaskReviewAnswer) {
        return serverMutation<TaskReviewingPerson>({
            endpoint: `/tasks/${taskId}/review`,
            data: answer,
            method: 'POST',
            wrapInData: false,
        });
    },

    /** The owner asks an Agent once more for a review that gave no answer. */
    async retryAgentReview(taskId: string, reviewId: string) {
        return serverMutation<TaskApprovingPerson>({
            endpoint: `/tasks/${taskId}/agent-reviews/${reviewId}/retry`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    /** `teamsAPI.listUsers` answers an empty list on a failure; this one lets it be told apart. */
    async listOrganizationPeople(organizationId: string) {
        return serverFetch<OrgUser[]>(`/organizations/${organizationId}/users`, { method: 'GET' });
    },
};
