import type { AgentRun } from '../entities/agent-run.entity';
import type { TaskAgentReview } from '../entities/task-agent-review.entity';
import { AGENT_REVIEW_BRIEF_MISSING } from './task-agent-review';
import { JOB_RUNTIME_NOT_CONFIGURED_REASON } from './task-dispatcher';

/** Why an Agent gave no answer about the work it was asked to review. */
export type AgentReviewProblem =
    | 'agent-gone'
    /** The Agent worked on the Task itself. */
    | 'own-work'
    /** Nothing is set up here to run Agents. */
    | 'no-runtime'
    /** The Agent works on a person's own computer, where a review cannot run. */
    | 'own-computer'
    | 'not-started'
    | 'run-failed'
    /** Somebody stopped the run. */
    | 'stopped'
    /** The run ended without calling its one tool. */
    | 'no-answer'
    /** A commit made during the review took the meaning from its answer. */
    | 'new-commit'
    /** From here on: no review was started at all. See `whyNoReviewStarted`. */
    | 'too-large'
    /** A changed file without text to read, such as a picture. */
    | 'unreadable-file'
    | 'no-changes'
    | 'no-pull-request'
    | 'pull-request-closed'
    | 'reviews-used-up'
    | 'switched-off'
    /** The pull request could not be read, also not at the last attempt. */
    | 'not-readable';

/**
 * May the Task's owner ask for the review again?
 *
 *  - `limit` : the Task has used all its automatic reviews.
 *  - `no`    : asking again cannot help, or there is nothing to ask again for.
 */
export type AgentReviewAskAgain = 'yes' | 'limit' | 'no';

/** The newest review of a Task by one Agent, for the people who wait for it. */
export interface TaskAgentLastReview {
    /** The review, or the approver's entry when no review was started: both can be asked again. */
    id: string;
    status: 'running' | 'answered' | 'not-run';
    reason: AgentReviewProblem | null;
    /** `null` when no review was started. */
    at: Date | null;
    askAgain: AgentReviewAskAgain;
}

/** The parts of a run this file reads. */
export type AgentReviewRun = Pick<AgentRun, 'status' | 'errorMessage'>;

/** A claimed review gets its run within seconds. Without one after this time, it never will. */
const RUN_EXPECTED_WITHIN_MS = 10 * 60 * 1000;

const NEVER_AGAIN: ReadonlySet<AgentReviewProblem> = new Set([
    'agent-gone',
    'own-work',
    'too-large',
    'unreadable-file',
    'no-changes',
    'no-pull-request',
    'pull-request-closed',
    'reviews-used-up',
    'switched-off',
]);

/** Can the same review have another result when somebody asks for it again? */
export function canHelpToAskAgain(problem: AgentReviewProblem): boolean {
    return !NEVER_AGAIN.has(problem);
}

/** A failure text of the platform that starts a run, or the ledger's own code. */
function problemOfFailure(text: string): AgentReviewProblem | null {
    if (text === 'agent-not-found') return 'agent-gone';
    if (text === AGENT_REVIEW_BRIEF_MISSING) return 'no-answer';
    const isUnconfigured =
        text === 'no-dispatcher' || text.startsWith(JOB_RUNTIME_NOT_CONFIGURED_REASON);
    if (isUnconfigured) return 'no-runtime';
    if (text.includes('fleet-delegation-scope')) return 'own-computer';
    return null;
}

function problemOfRefusal(code: string): AgentReviewProblem {
    if (code === 'self-review') return 'own-work';
    if (code === 'stale-head' || code === 'superseded') return 'new-commit';
    return 'no-answer';
}

function problemOfRun(run: AgentReviewRun): AgentReviewProblem | null {
    if (run.status === 'cancelled') return 'stopped';
    if (run.status === 'completed') return 'no-answer';
    if (run.status !== 'failed') return null;
    const error = run.errorMessage ?? '';
    const known = problemOfFailure(error);
    if (known) return known;
    return error.startsWith('dispatch-failed') ? 'not-started' : 'run-failed';
}

/** What went wrong with a review. `null` while it runs, and once it has its answer. */
export function agentReviewProblem(
    review: TaskAgentReview,
    run: AgentReviewRun | null,
    now: Date = new Date(),
): AgentReviewProblem | null {
    switch (review.state) {
        case 'approved':
        case 'changes-requested':
            return null;
        case 'refused':
            return problemOfRefusal(review.refusalCode ?? '');
        case 'failed':
            return problemOfFailure(review.refusalCode ?? '') ?? 'not-started';
        case 'dispatched': {
            if (run) return problemOfRun(run);
            const age = now.getTime() - new Date(review.createdAt).getTime();
            return age > RUN_EXPECTED_WITHIN_MS ? 'not-started' : null;
        }
    }
}

export function describeLastReview(input: {
    review: TaskAgentReview;
    run: AgentReviewRun | null;
    agentExists: boolean;
    limitReached: boolean;
    now?: Date;
}): TaskAgentLastReview {
    const { review, run, agentExists, limitReached, now } = input;
    const at = review.decidedAt ?? review.createdAt;
    const found = agentReviewProblem(review, run, now);
    if (found === null) {
        const isAnswered = review.state !== 'dispatched';
        const status = isAnswered ? 'answered' : 'running';
        return { id: review.id, status, reason: null, at, askAgain: 'no' };
    }
    const reason = agentExists ? found : 'agent-gone';
    const askAgain = askAgainFor(reason, limitReached);
    return { id: review.id, status: 'not-run', reason, at, askAgain };
}

function askAgainFor(reason: AgentReviewProblem, limitReached: boolean): AgentReviewAskAgain {
    if (!canHelpToAskAgain(reason)) return 'no';
    return limitReached ? 'limit' : 'yes';
}

/**
 * The newest of some reviews. A review takes the lowest free place in the Task's budget and never
 * gives it back, so the place tells the order also for two reviews of the same second.
 */
export function newestReview(reviews: readonly TaskAgentReview[]): TaskAgentReview | null {
    let newest: TaskAgentReview | null = null;
    for (const review of reviews) {
        if (!newest || Number(review.slot) > Number(newest.slot)) newest = review;
    }
    return newest;
}
