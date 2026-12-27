import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { failureTextKey } from './api/answer-without-reason';
import { NO_ANSWER_DIGEST } from './no-answer-error';

/** What a server action "answers" when none of its own answers arrived. */
export interface LostAnswer {
    success: false;
    /** What to tell the person, in the page language. */
    error: string;
    isLostAnswer: true;
}

export function isLostAnswer(answer: unknown): answer is LostAnswer {
    return (answer as Partial<LostAnswer> | null | undefined)?.isLostAnswer === true;
}

/** Next gives an error a digest when the action threw on the server. */
function threwOnServer(error: unknown): boolean {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest !== 'string') return false;
    return digest !== NO_ANSWER_DIGEST;
}

/**
 * The text of `api.errors` for the error a server action's promise ended with. Without a digest
 * there was no answer: the connection was lost, or a gateway answered in place of the web app.
 */
export function lostAnswerTextKey(error: unknown, canRepeat: boolean) {
    if (unstable_isUnrecognizedActionError(error)) return 'outdatedPage';
    if (threwOnServer(error)) return failureTextKey('serverFailed', canRepeat);
    return failureTextKey('noAnswer', canRepeat);
}
