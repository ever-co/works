'use client';

import { useCallback } from 'react';
import type { FleetLinkError } from '@ever-works/contracts';
import { useAnswerOf, type AnswerOptions } from '@/lib/hooks/use-answer-of';
import { useLatestRef } from '@/lib/hooks/use-latest-ref';
import { isLostAnswer } from '@/lib/lost-answer';

interface LostFleetAnswer {
    ok: false;
    error: FleetLinkError;
}

interface LostCheckoutAnswer {
    success: false;
    code: null;
    hint: string;
    details: null;
}

/**
 * `useAnswerOf` for the actions of a computer that answer `{ ok, error }`. After a lost connection
 * the hint of the error is what to tell the person. The function stays the same between renders, so
 * an effect that loads something may depend on it.
 */
export function useFleetAnswerOf() {
    const answerOf = useLatestRef(useAnswerOf());

    return useCallback(
        async <T>(answer: Promise<T>, options?: AnswerOptions): Promise<T | LostFleetAnswer> => {
            const result = await answerOf.current(answer, options);
            if (!isLostAnswer(result)) return result;
            return { ok: false, error: { code: 'internal', hint: result.error } };
        },
        [answerOf],
    );
}

/** The same for the actions of a checkout, which answer `{ success, code, hint }`. */
export function useCheckoutAnswerOf() {
    const answerOf = useLatestRef(useAnswerOf());

    return useCallback(
        async <T>(answer: Promise<T>, options?: AnswerOptions): Promise<T | LostCheckoutAnswer> => {
            const result = await answerOf.current(answer, options);
            if (!isLostAnswer(result)) return result;
            return { success: false, code: null, hint: result.error, details: null };
        },
        [answerOf],
    );
}
