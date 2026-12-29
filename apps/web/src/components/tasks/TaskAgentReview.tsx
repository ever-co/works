'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { AgentReviewProblem, TaskAgentLastReview } from '@/lib/api/task-people.shared';

const PROBLEM_KEYS = {
    'agent-gone': 'agentReview.agentGone',
    'own-work': 'agentReview.ownWork',
    'no-runtime': 'agentReview.noRuntime',
    'own-computer': 'agentReview.ownComputer',
    'not-started': 'agentReview.notStarted',
    'run-failed': 'agentReview.runFailed',
    stopped: 'agentReview.stopped',
    'no-answer': 'agentReview.noAnswer',
    'new-commit': 'agentReview.newCommit',
    'too-large': 'agentReview.tooLarge',
    'unreadable-file': 'agentReview.unreadableFile',
    'no-changes': 'agentReview.noChanges',
    'no-pull-request': 'agentReview.noPullRequest',
    'pull-request-closed': 'agentReview.pullRequestClosed',
    'reviews-used-up': 'agentReview.limitReached',
    'switched-off': 'agentReview.switchedOff',
    'not-readable': 'agentReview.notReadable',
} as const satisfies Record<AgentReviewProblem, string>;

/** No Agent can review the work as it is, and the sentence of the reason names no way out. */
const NEEDS_A_PERSON: ReadonlySet<AgentReviewProblem> = new Set([
    'too-large',
    'unreadable-file',
    'no-changes',
    'no-pull-request',
    'pull-request-closed',
    'reviews-used-up',
    'switched-off',
]);

/** What became of the review by an Agent a Task waits for, and the way to ask for it again. */
export function TaskAgentReview({
    review,
    approvalRequired,
    sending,
    locked,
    onAskAgain,
}: {
    review: TaskAgentLastReview;
    /** The Task cannot move to Done without this approval. */
    approvalRequired: boolean;
    sending: boolean;
    locked: boolean;
    /** `null` for somebody who may not ask. */
    onAskAgain: (() => void) | null;
}) {
    const t = useTranslations('dashboard.tasksPage.people');
    if (review.status === 'answered') return null;
    if (review.status === 'running') {
        return (
            <p className="ms-5.5 mt-0.5 text-[11px] text-text-muted">{t('agentReview.running')}</p>
        );
    }

    const reason = review.reason ?? 'not-started';
    const problem = PROBLEM_KEYS[reason] ?? PROBLEM_KEYS['not-started'];
    const canAsk = review.askAgain === 'yes' && onAskAgain !== null;
    const waitsForAPerson = approvalRequired && NEEDS_A_PERSON.has(reason);
    return (
        <div className="ms-5.5 mt-1 space-y-1.5" data-testid="task-agent-review">
            <p className="text-xs text-danger">{t(problem)}</p>
            {review.askAgain === 'limit' && (
                <p className="text-xs text-text-muted">{t('agentReview.limitReached')}</p>
            )}
            {waitsForAPerson && (
                <p className="text-xs text-text-muted">{t('agentReview.askAPerson')}</p>
            )}
            {canAsk && (
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={locked}
                    loading={sending}
                    onClick={onAskAgain}
                >
                    {t('agentReview.askAgain')}
                </Button>
            )}
        </div>
    );
}
