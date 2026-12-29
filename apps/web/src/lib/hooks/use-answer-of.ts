import { useCallback, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { unstable_rethrow } from 'next/navigation';
import { lostAnswerTextKey, type LostAnswer } from '@/lib/lost-answer';

export interface AnswerOptions {
    /** A second try does no harm, so the text only asks to try again. */
    canRepeat?: boolean;
}

/**
 * The answer of a server action, or a `LostAnswer` when none arrived. An action called without this
 * rejects then, and inside `startTransition` that puts the error page in place of everything the
 * person typed. A redirect or a not-found of the action still goes to Next.
 * The returned function never changes, so an effect that reads with it does not read again.
 */
export function useAnswerOf() {
    const t = useTranslations('api.errors');
    const tRef = useRef(t);

    useEffect(() => {
        tRef.current = t;
    });

    return useCallback(
        async <T>(
            answer: Promise<T>,
            { canRepeat = false }: AnswerOptions = {},
        ): Promise<T | LostAnswer> => {
            try {
                return await answer;
            } catch (error) {
                unstable_rethrow(error);
                const text = tRef.current(lostAnswerTextKey(error, canRepeat));
                return { success: false, error: text, isLostAnswer: true };
            }
        },
        [],
    );
}
