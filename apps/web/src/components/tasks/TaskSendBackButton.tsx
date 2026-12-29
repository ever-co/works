'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Undo2 } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import type { RunBatchItemResult } from '@/lib/api/tasks';
import { RUN_AGENT_AMBIGUOUS, RUN_ALREADY_IN_FLIGHT, RUN_NO_AGENT } from '@/lib/api/tasks.shared';
import { cn } from '@/lib/utils/cn';
import { isRunRefused, runRefusalKey, runRefusalText, saysNothingStarted } from './run-refusal';
import { SendBackDialog } from './SendBackDialog';

/** The start refusals the Run menu has its own sentence for. */
const START_REFUSALS: ReadonlyMap<string, 'alreadyInFlight' | 'noAgentAssigned' | 'pickAgent'> =
    new Map([
        [RUN_ALREADY_IN_FLIGHT, 'alreadyInFlight'],
        [RUN_NO_AGENT, 'noAgentAssigned'],
        [RUN_AGENT_AMBIGUOUS, 'pickAgent'],
    ]);

/** A run held for this reason is not started later, unlike every other waiting run. */
const OUT_OF_CREDITS = 'insufficient-credits';

interface StartRefusal {
    readonly reason: string;
    /** The reason already says that nothing started, so the sentence around it does not. */
    readonly saysNothingStarted: boolean;
}

/** Why the new run did not start, or null when it did or waits in the queue. */
function useStartRefusal() {
    const t = useTranslations('dashboard.tasksPage.runMenu');
    const tSchedules = useTranslations('dashboard.schedules.runNow');
    const because = (reason: string): StartRefusal => ({ reason, saysNothingStarted: false });
    /** The API's own words, or only that nothing started when it gave none. */
    const inApiWords = (words: string): StartRefusal => {
        if (words) return because(words);
        return { reason: t('refusedFallback'), saysNothingStarted: true };
    };

    return (result: RunBatchItemResult): StartRefusal | null => {
        if (!result.ok) {
            const key = START_REFUSALS.get(result.error.code);
            if (key) return because(t(key));
            return inApiWords(result.error.message);
        }
        if (result.run.queuedReason === OUT_OF_CREDITS) return because(tSchedules('creditsToast'));
        if (!isRunRefused(result.run)) return null;
        const key = runRefusalKey(result.run.error);
        if (key) {
            return { reason: t(`refusals.${key}`), saysNothingStarted: saysNothingStarted(key) };
        }
        return inApiWords(runRefusalText(result.run.error, ''));
    };
}

interface Outcome {
    readonly text: string;
    readonly isProblem: boolean;
}

/** Send a Task in review back to its Agent with feedback, and say what came of it. */
export function TaskSendBackButton({ taskId }: { taskId: string }) {
    const t = useTranslations('dashboard.tasksPage.sendBack');
    const startRefusal = useStartRefusal();
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [feedback, setFeedback] = useState('');
    const [outcome, setOutcome] = useState<Outcome | null>(null);

    const outcomeOf = (result: RunBatchItemResult | null): Outcome => {
        if (!result) return { text: t('sentSaved'), isProblem: false };
        const refusal = startRefusal(result);
        if (refusal?.saysNothingStarted) {
            return { text: t('sentWithReason', { reason: refusal.reason }), isProblem: true };
        }
        if (refusal) {
            return { text: t('sentNotStarted', { reason: refusal.reason }), isProblem: true };
        }
        const isWaiting = result.ok && result.run.parked;
        if (isWaiting) return { text: t('sentQueued'), isProblem: false };
        return { text: t('sentRunning'), isProblem: false };
    };

    const open = () => {
        setOutcome(null);
        setIsOpen(true);
    };

    const handleSent = (result: RunBatchItemResult | null) => {
        setIsOpen(false);
        setFeedback('');
        setOutcome(outcomeOf(result));
        router.refresh();
    };

    return (
        <>
            <button
                type="button"
                onClick={open}
                title={t('title')}
                data-testid="task-send-back-button"
                className="inline-flex items-center gap-1 rounded border border-border dark:border-border-dark px-2.5 py-1.5 text-xs font-medium transition-colors hover:border-primary hover:text-primary"
            >
                <Undo2 className="w-3 h-3 shrink-0 rtl:-scale-x-100" aria-hidden />
                {t('action')}
            </button>
            {/* A line of its own below the buttons, like the answer of Run. */}
            {outcome && (
                <p
                    role={outcome.isProblem ? 'alert' : 'status'}
                    data-testid="task-send-back-outcome"
                    className={cn(
                        'order-last w-0 min-w-full wrap-break-word text-[10px]',
                        outcome.isProblem ? 'text-danger' : 'text-text-muted',
                    )}
                >
                    {outcome.text}
                </p>
            )}
            {isOpen && (
                <SendBackDialog
                    taskId={taskId}
                    feedback={feedback}
                    onFeedbackChange={setFeedback}
                    onClose={() => setIsOpen(false)}
                    onSent={handleSent}
                />
            )}
        </>
    );
}
