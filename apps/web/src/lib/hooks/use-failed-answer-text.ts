import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import {
    failureTextKey,
    failureWithoutReason,
    type FailureWithoutReason,
} from '@/lib/api/answer-without-reason';
import { isRequestLimit } from '@/lib/api/request-limit';
import { gotNoAnswer } from '@/lib/no-answer-error';

const NO_ANSWER = 0;
const UNREADABLE_SUCCESS = 200;

interface FailedBrowserAnswer {
    /** 0 when no answer came, as `XMLHttpRequest` reports it. */
    status: number;
    /** The parsed answer, null when it could not be read. */
    body: unknown;
}

interface FailedAnswerTextOptions {
    /** The page's own text, for an answer that says nothing more. */
    fallback: string;
    /** The request leaves no change to look for, so the text only asks to try again. */
    changesNothing?: boolean;
}

function messageOf(body: unknown): string | null {
    const message = (body as { message?: unknown } | null | undefined)?.message;
    if (Array.isArray(message)) return message.join(', ') || null;
    if (typeof message === 'string') return message || null;
    return null;
}

function failureOf(status: number, message: string | null): FailureWithoutReason | null {
    if (status === 0) return 'noAnswer';

    const isUnreadableSuccess = status >= 200 && status < 300;
    if (isUnreadableSuccess) return 'serverFailed';

    // The web app's own route answers this way when it does not reach the API.
    const isFailureWithoutText = status === 500 && message === null;
    if (isFailureWithoutText) return 'serverFailed';

    return failureWithoutReason({ status, statusText: '', message, code: undefined });
}

/** The answer behind an error thrown while a request ran: none came, or a success could not be read. */
export function answerOfThrownError(error: unknown): FailedBrowserAnswer {
    if (gotNoAnswer(error)) return { status: NO_ANSWER, body: null };
    return { status: UNREADABLE_SUCCESS, body: null };
}

/**
 * The text for a failed answer to a request the browser made itself: the reason the API gives,
 * else what `serverFetch` says for the same failure, else the page's own text.
 */
export function useFailedAnswerText() {
    const t = useTranslations('api.errors');
    const tLimit = useTranslations('anonymousAccount.save.errors');

    return useCallback(
        (
            { status, body }: FailedBrowserAnswer,
            { fallback, changesNothing = false }: FailedAnswerTextOptions,
        ): string => {
            const message = messageOf(body);
            if (isRequestLimit(status, message)) return tLimit('tooManyAttempts');

            const failure = failureOf(status, message);
            if (failure) return t(failureTextKey(failure, changesNothing));
            return message ?? fallback;
        },
        [t, tLimit],
    );
}
