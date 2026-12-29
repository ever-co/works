import { useCallback } from 'react';
import { toast } from 'sonner';
import { logout } from '@/app/actions/auth';
import { isLostAnswer } from '@/lib/lost-answer';
import { useAnswerOf } from './use-answer-of';

/**
 * Signs the person out. The sign-out leaves for the login page, so only one that got no answer
 * comes back here. The person is then told, and does not walk away from an open session.
 */
export function useSignOut() {
    const answerOf = useAnswerOf();

    return useCallback(
        async (signOut: () => Promise<unknown> = logout): Promise<void> => {
            const answer = await answerOf(signOut(), { canRepeat: true });
            if (isLostAnswer(answer)) toast.error(answer.error);
        },
        [answerOf],
    );
}
