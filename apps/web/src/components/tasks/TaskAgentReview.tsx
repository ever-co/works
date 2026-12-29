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
} as const satisfies Record<AgentReviewProblem, string>;

/** What became of the review by an Agent a Task waits for, and the way to ask for it again. */
export function TaskAgentReview({
    review,
    sending,
    locked,
    onAskAgain,
}: {
    review: TaskAgentLastReview;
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

    const problem = PROBLEM_KEYS[review.reason ?? 'not-started'] ?? PROBLEM_KEYS['not-started'];
    const canAsk = review.askAgain === 'yes' && onAskAgain !== null;
    return (
        <div className="ms-5.5 mt-1 space-y-1.5" data-testid="task-agent-review">
            <p className="text-xs text-danger">{t(problem)}</p>
            {review.askAgain === 'limit' && (
                <p className="text-xs text-text-muted">{t('agentReview.limitReached')}</p>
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
