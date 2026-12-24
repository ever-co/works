/**
 * What `fetch` says when the connection is lost: Node before an answer comes and in the middle of
 * one, then the browser engines. The text is English in every language. Some browsers add the
 * host at the end.
 */
const LOST_CONNECTION_TEXTS = [
    'fetch failed',
    'terminated',
    'Failed to fetch',
    'Load failed',
    'NetworkError when attempting to fetch resource',
] as const;

/** True when the connection was lost, so there is no message of the server to show. */
export function isLostConnection(error: unknown): boolean {
    if (!(error instanceof Error) || error.name !== 'TypeError') return false;
    return LOST_CONNECTION_TEXTS.some((text) => error.message.startsWith(text));
}

/** True when a time limit ended the request. A request the caller gave up is an `AbortError`. */
function isTimeLimit(error: unknown): boolean {
    return (error as { name?: unknown } | null)?.name === 'TimeoutError';
}

/** True when a request ended without an answer of the server. */
export function gotNoAnswer(error: unknown): boolean {
    return isLostConnection(error) || isTimeLimit(error);
}

/**
 * An error page only gets the digest of a server error, never its message. This one tells it that
 * there was no answer.
 */
export const NO_ANSWER_DIGEST = 'NO_ANSWER';

/**
 * A request to the API that got no answer. Its message is for the person, in the page language;
 * `cause` is the original error.
 *
 * It stays a `TypeError`, the kind `fetch` itself throws, for code that tells an API that is down
 * from one that refused.
 */
export class NoAnswerError extends TypeError {
    readonly digest = NO_ANSWER_DIGEST;

    constructor(message: string, cause: unknown) {
        super(message, { cause });
        this.name = 'NoAnswerError';
    }
}
