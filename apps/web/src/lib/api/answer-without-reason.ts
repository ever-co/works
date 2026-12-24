/** What the API writes for an error it did not expect. English in every language. */
const UNEXPECTED_ERROR_TEXT = 'Internal server error';

/** What a gateway, or the API itself, writes for these statuses when it gives no reason. */
const GATEWAY_TEXTS: Record<number, string> = {
    502: 'Bad Gateway',
    503: 'Service Unavailable',
    504: 'Gateway Timeout',
};

export type FailureWithoutReason = 'serverFailed' | 'noAnswer';

interface FailedAnswer {
    status: number;
    statusText: string;
    /** The text of the answer, null when it has none. */
    message: string | null;
    code: string | undefined;
}

function isGatewayWithoutReason({ status, statusText, message, code }: FailedAnswer): boolean {
    const usualText = GATEWAY_TEXTS[status];
    if (!usualText || code) return false;
    if (!message) return true;

    const textsWithoutReason = [usualText, statusText, `${status} ${statusText}`];
    return textsWithoutReason.includes(message);
}

/**
 * Tells what to say about a failed answer that gives no reason: the server failed, or a gateway
 * got no answer from it. Null when the answer has something to tell the person.
 */
export function failureWithoutReason(answer: FailedAnswer): FailureWithoutReason | null {
    const isUnexpectedError = answer.status === 500 && answer.message === UNEXPECTED_ERROR_TEXT;
    if (isUnexpectedError) return 'serverFailed';
    if (isGatewayWithoutReason(answer)) return 'noAnswer';
    return null;
}

/**
 * The text of `api.errors` for a failure without a reason. A change may have been made although
 * the server failed, so its text asks to look first.
 */
export function failureTextKey(failure: FailureWithoutReason, changesNothing: boolean) {
    if (changesNothing) return failure;
    return `${failure}ToChange` as const;
}
