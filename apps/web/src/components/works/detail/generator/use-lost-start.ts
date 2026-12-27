import { useCallback, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { getWorkForStatusRefresh } from '@/app/actions/dashboard/works';
import { getWorkGenerationStatusAction } from '@/app/actions/onboarding/generation-status';
import { GenerateStatusType } from '@/lib/api/enums';
import type { Work } from '@/lib/api/types-only';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';

const ASK_EVERY_MS = 3_000;
const STOP_ASKING_AFTER_MS = 2 * 60_000;

const pause = () => new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));

interface LostStartHandlers {
    /** The start had arrived, the generation runs. */
    onRunning: () => void;
    /** A generation ran and finished since the press. */
    onEnded: () => void;
    /** There is still no answer. The text says why. */
    onNoAnswer: (text: string) => void;
}

/** When the newest generation of the Work started, running or finished. */
function newestStartOf(work: Work): string | null {
    return work.lastRun?.generation?.startedAt ?? null;
}

/**
 * For a start that got no answer: the server may have taken it all the same, so a second press
 * could pay for a second generation. This asks for the Work instead.
 *
 * It never reloads the page. A new version of the web app would answer that with a fresh page, and
 * what the person typed would be gone.
 */
export function useLostStart(work: Work, { onRunning, onEnded, onNoAnswer }: LostStartHandlers) {
    const t = useTranslations('api.errors');
    const answerOf = useAnswerOf();
    const isLost = useRef(false);
    const newestStartBefore = useRef<string | null>(null);
    const currentWatch = useRef(0);

    const stopWatching = useCallback(() => {
        currentWatch.current += 1;
    }, []);

    useEffect(() => stopWatching, [stopWatching]);

    const settle = (handler: () => void) => {
        isLost.current = false;
        stopWatching();
        handler();
    };

    /** Trying again never helps once the session ended, so that case has its own sentence. */
    const textOfFailedQuestion = async (): Promise<string> => {
        const answer = await answerOf(getWorkGenerationStatusAction(work.id));
        const hasSessionEnded = 'reason' in answer && answer.reason === 'unauthenticated';
        if (hasSessionEnded) return t('unauthorizedLogin');
        return t('noAnswer');
    };

    /** Asks once. True when the server answers that no generation started since the press. */
    const isMissing = async (isStopped = () => false): Promise<boolean> => {
        const current = await answerOf(getWorkForStatusRefresh(work.id), { canRepeat: true });
        if (isStopped()) return false;

        if (isLostAnswer(current)) {
            onNoAnswer(current.error);
            return false;
        }
        // The question itself failed, which says nothing about the start.
        if (current === null) {
            const text = await textOfFailedQuestion();
            if (!isStopped()) onNoAnswer(text);
            return false;
        }
        if (current.generateStatus?.status === GenerateStatusType.GENERATING) {
            settle(onRunning);
            return false;
        }

        const newestStart = newestStartOf(current);
        const hasNewStart = newestStart !== null && newestStart !== newestStartBefore.current;
        if (hasNewStart) settle(onEnded);
        return !hasNewStart;
    };

    const watch = async () => {
        stopWatching();
        const thisWatch = currentWatch.current;
        const isStopped = () => thisWatch !== currentWatch.current;
        const stopAt = Date.now() + STOP_ASKING_AFTER_MS;

        while (Date.now() < stopAt) {
            await pause();
            if (isStopped()) return;
            await isMissing(isStopped);
            if (isStopped()) return;
        }
    };

    /** Call it when a start got no answer. */
    const lose = () => {
        if (!isLost.current) {
            isLost.current = true;
            newestStartBefore.current = newestStartOf(work);
        }
        void watch();
    };

    /** True when a new start cannot be the second one for the same press. */
    const canStart = async (): Promise<boolean> => {
        stopWatching();
        if (!isLost.current) return true;

        const canStartAgain = await isMissing();
        const isStillUnknown = !canStartAgain && isLost.current;
        if (isStillUnknown) void watch();
        return canStartAgain;
    };

    /** The server refused a start because a generation runs. True when that is the lost one. */
    const isRunningOne = (): boolean => isLost.current;

    return { lose, canStart, isRunningOne };
}
