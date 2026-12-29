import type { TaskAgentReview } from '../entities/task-agent-review.entity';
import type { Task } from '../entities/task.entity';
import {
    canHelpToAskAgain,
    newestReview,
    type AgentReviewProblem,
    type TaskAgentLastReview,
} from './task-agent-last-review';
import type { AgentReviewDispatchReason } from './task-agent-review';

/**
 * What the planner's reason means to a person. A reason that is not here is one Agent's own
 * (`self-review`), or nothing a person has to know.
 */
const PROBLEM_OF_REASON: Readonly<Partial<Record<AgentReviewDispatchReason, AgentReviewProblem>>> =
    {
        'diff-too-large': 'too-large',
        'diff-incomplete': 'unreadable-file',
        'diff-empty': 'no-changes',
        'no-pull-request': 'no-pull-request',
        'pr-closed': 'pull-request-closed',
        'budget-spent': 'reviews-used-up',
        disabled: 'switched-off',
        'no-work': 'not-readable',
        'pr-unreadable': 'not-readable',
        'head-unknown': 'not-readable',
        'diff-unavailable': 'not-readable',
        'reviewer-unreadable': 'not-started',
        'budget-unreadable': 'not-started',
        error: 'not-started',
    };

/** What the planner left on the Task. */
type PlannedTask = Pick<
    Task,
    'prNumber' | 'agentReviewPlanKey' | 'agentReviewPlanState' | 'agentReviewPlanReason'
>;

/** `planKey` names the commit the Task is on now, so the reason for an older one does not count. */
function problemOfPlan(task: PlannedTask, planKey: string | null): AgentReviewProblem | null {
    if (planKey === null || task.agentReviewPlanKey !== planKey) return null;
    const state = task.agentReviewPlanState;
    const isOver = state === 'refused' || state === 'exhausted';
    if (!isOver) return null;
    const reason = task.agentReviewPlanReason as AgentReviewDispatchReason;
    return PROBLEM_OF_REASON[reason] ?? null;
}

/** Why nobody will start a review by one Agent, or `null` when it can still start. */
export function whyNoReviewStarted(input: {
    task: PlannedTask;
    planKey: string | null;
    agentExists: boolean;
    hasWorkedOnTask: boolean;
    isSwitchedOff: boolean;
    limitReached: boolean;
}): AgentReviewProblem | null {
    if (!input.agentExists) return 'agent-gone';
    if (input.hasWorkedOnTask) return 'own-work';
    if (input.isSwitchedOff) return 'switched-off';
    if (!input.task.prNumber) return 'no-pull-request';
    if (input.limitReached) return 'reviews-used-up';
    return problemOfPlan(input.task, input.planKey);
}

/** Do the reviews by one approver say what became of the commit the Task is on now? */
export function coversPresentCommit(
    reviews: readonly TaskAgentReview[],
    headSha: string | null,
): boolean {
    if (newestReview(reviews) === null) return false;
    return headSha === null || reviews.some((review) => review.headSha === headSha);
}

export function describeNotStarted(
    approverId: string,
    problem: AgentReviewProblem,
): TaskAgentLastReview {
    const askAgain = canHelpToAskAgain(problem) ? 'yes' : 'no';
    return { id: approverId, status: 'not-run', reason: problem, at: null, askAgain };
}
