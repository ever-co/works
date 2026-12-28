import { unstable_rethrow } from 'next/navigation';

export const NO_ANSWER_CODE = 'NO_ANSWER';

/**
 * The answer of a server action, or `NO_ANSWER` when none came back, for example because the connection
 * dropped. The rejection of such a call inside a transition would replace the whole page by its error screen.
 * A redirect, for example to the sign-in page, still goes through.
 */
export async function answerOrNone<Answer>(
    answer: Promise<Answer>,
): Promise<Answer | { ok: false; code: typeof NO_ANSWER_CODE }> {
    try {
        return await answer;
    } catch (error) {
        unstable_rethrow(error);
        return { ok: false, code: NO_ANSWER_CODE };
    }
}
