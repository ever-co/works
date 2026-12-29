/** Sent with a deploy that GitHub refused to start, so a screen can say it in its own language. */
export const DEPLOY_START_REFUSED_CODE = 'DEPLOY_START_REFUSED';

export type WorkflowStartRefusalReason =
    /** The connected account may not run workflows there, or its access has ended. */
    | 'permission'
    | 'rate-limit'
    /** GitHub failed or could not be reached. */
    | 'unavailable'
    | 'workflow-not-found'
    /** The workflow is there, GitHub does not take it (its inputs, its trigger, switched off). */
    | 'workflow-rejected'
    /** The start file of the hosting provider could not be written into the website repository. */
    | 'start-file-not-added'
    /** The website's template has no start file for the hosting provider. */
    | 'start-file-unknown';

export interface WorkflowStartRefusal {
    reason: WorkflowStartRefusalReason;
    /** GitHub's own words, for the log and the deployment's record. */
    detail: string;
}

/** The outcome of starting the deploy workflow of a website repository. */
export interface WorkflowStart {
    started: boolean;
    /** Set when GitHub refused and the website was left as it was. */
    refusal?: WorkflowStartRefusal;
    /** The commit that went online, when the deployment itself could tell. */
    commitSha?: string;
    /** The start files the website repository did not have and got for this start. */
    addedStartFiles?: readonly string[];
}

const RATE_LIMIT_TEXT = /rate limit|abuse detection/i;
const SWITCHED_OFF_TEXT = /\bdisabled\b/i;

const REASON_TEXT: Record<WorkflowStartRefusalReason, string> = {
    permission:
        'GitHub did not start the build: the connected account may not run workflows in the ' +
        'website repository. Check the GitHub connection and that Actions are switched on for ' +
        'the repository, then try again.',
    'rate-limit':
        'GitHub did not start the build: it limits the number of requests at the moment. Try ' +
        'again in a few minutes.',
    unavailable:
        'GitHub did not start the build: it did not answer as expected. Try again in a few minutes.',
    'workflow-not-found':
        'GitHub did not start the build: it does not find the deploy workflow of the website ' +
        'repository. Check that Actions are switched on for the repository and that its default ' +
        'branch holds the workflow, then try again.',
    'workflow-rejected':
        'GitHub did not start the build: it does not accept the deploy workflow of the website ' +
        'repository. Open the Actions tab of the repository to see why, then try again.',
    'start-file-not-added':
        'The build did not start: the start file of this hosting provider could not be added to ' +
        'the website repository. Check that the connected account may write to its branch and to ' +
        'its workflows, and that the branch is not protected, then try again.',
    'start-file-unknown':
        'The build did not start: the template of this website has no start file for this hosting ' +
        'provider. Choose another provider or another template.',
};

/**
 * Why GitHub refused every workflow of `errors`, which are in the order they were tried. A provider
 * may offer a second workflow for older websites, so a "not found" is the reason only when no
 * other answer came.
 */
export function workflowStartRefusal(errors: readonly unknown[]): WorkflowStartRefusal {
    const telling = errors.find((error) => statusOf(error) !== 404) ?? errors[0];
    return { reason: reasonOf(telling), detail: messageOf(telling) };
}

/** GitHub refused a workflow that is switched off, which another version of its file does not change. */
export function isWorkflowSwitchedOff(refusal: WorkflowStartRefusal): boolean {
    return refusal.reason === 'workflow-rejected' && SWITCHED_OFF_TEXT.test(refusal.detail);
}

/** GitHub's workflow file takes no commit, so it can only deploy the newest version. */
export function isCommitNotAccepted(refusal: WorkflowStartRefusal): boolean {
    return refusal.reason === 'workflow-rejected' && refusal.detail.includes('commit_sha');
}

/** What the person reads: the reason, the next step, and that their work is still there. */
export function workflowStartRefusalText(refusal: WorkflowStartRefusal): string {
    return `${REASON_TEXT[refusal.reason]} Your pages were not changed.`;
}

function reasonOf(error: unknown): WorkflowStartRefusalReason {
    const status = statusOf(error);
    const isRateLimit = status === 429 || RATE_LIMIT_TEXT.test(messageOf(error));
    if (isRateLimit) return 'rate-limit';
    if (status === 401 || status === 403) return 'permission';
    if (status === 404) return 'workflow-not-found';
    if (status === 422) return 'workflow-rejected';
    return 'unavailable';
}

function statusOf(error: unknown): number | undefined {
    const answer = error as { status?: unknown; response?: { status?: unknown } } | null;
    const status = answer?.status ?? answer?.response?.status;
    return typeof status === 'number' ? status : undefined;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
