import type { EventSourceFailureReason } from '@ever-works/contracts';

/**
 * Why a service did not answer a pull, read from the error of its client.
 *
 * Every connector uses the client library of its service, and each library puts the answer
 * somewhere else: a number in `status`, `statusCode`, `code` or `response.status`, or a word such as
 * `invalid_auth`. Only these fields are read. The message of an error is free text, with one
 * exception: the Zoom client has nothing but a message, which starts with `[status/code]`.
 *
 * Pipedrive throws the answer itself, a plain object with the number in `errorCode`.
 */

const WORDS: ReadonlyArray<readonly [EventSourceFailureReason, ReadonlySet<string>]> = [
    // First: Google answers a reached limit with 403, which is otherwise a missing right.
    [
        'rate_limited',
        new Set([
            'ratelimited',
            'rate_limited',
            'slack_webapi_rate_limited_error',
            'ratelimitexceeded',
            'userratelimitexceeded',
            'quotaexceeded',
            'dailylimitexceeded',
            'resource_exhausted',
        ]),
    ],
    [
        'credential_rejected',
        new Set([
            'invalid_auth',
            'not_authed',
            'token_revoked',
            'token_expired',
            'account_inactive',
            'unauthorized',
            'unauthenticated',
            'authenticationerror',
            'authenticationrequired',
            'expiredtoken',
            'invalidtoken',
            'invalid_grant',
            'invalid_client',
            'invalid_token',
        ]),
    ],
    [
        'permission_missing',
        new Set([
            'missing_scope',
            'team_access_not_granted',
            'restricted_action',
            'no_permission',
            'access_denied',
            'restricted_resource',
            'permission_denied',
            'insufficientpermissions',
            'featurenotaccessible',
            'forbidden',
        ]),
    ],
    // Slack hides a private channel from an app that is not in it: it says there is no such channel.
    ['not_a_member', new Set(['not_in_channel', 'channel_not_found'])],
    [
        'unreachable',
        new Set([
            'econnrefused',
            'econnreset',
            'econnaborted',
            'enotfound',
            'etimedout',
            'eai_again',
            'ehostunreach',
            'enetunreach',
            'und_err_connect_timeout',
            'und_err_headers_timeout',
            'und_err_body_timeout',
            'und_err_socket',
            'slack_webapi_request_error',
            'internal_error',
            'fatal_error',
            'service_unavailable',
            'notionhq_client_request_timeout',
            'networkerror',
            'mastotimeouterror',
            'timeouterror',
            'aborterror',
        ]),
    ],
];

/** Zoom: "Invalid access token, does not contain scopes", sent with status 400. */
const ZOOM_MISSING_SCOPE = 4711;
const ZOOM_MESSAGE = /^\[(\d{3})(?:\/(\d+))?\]/;

/** How many errors behind the first one are looked at. */
const MAX_CAUSES = 3;

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown): Fields {
    return value !== null && typeof value === 'object' ? (value as Fields) : {};
}

function reasonsIn(errors: unknown): unknown[] {
    return Array.isArray(errors) ? errors.map((entry) => fieldsOf(entry).reason) : [];
}

function wordsOf(error: Fields): Set<string> {
    const answer = fieldsOf(fieldsOf(error.response).data);
    const answerError = fieldsOf(answer.error);
    const candidates = [
        error.code,
        error.type,
        error.error,
        error.name,
        fieldsOf(error.data).error,
        answer.error,
        answerError.status,
        ...reasonsIn(error.errors),
        ...reasonsIn(answerError.errors),
    ];
    const words = candidates.filter((word): word is string => typeof word === 'string');
    return new Set(words.map((word) => word.toLowerCase()));
}

function reasonOfWords(words: Set<string>): EventSourceFailureReason | null {
    for (const [reason, known] of WORDS) {
        if ([...words].some((word) => known.has(word))) return reason;
    }
    return null;
}

function statusIn(value: unknown): number | null {
    const status = typeof value === 'string' && /^\d{3}$/.test(value) ? Number(value) : value;
    const isStatus = typeof status === 'number' && status >= 400 && status <= 599;
    return isStatus ? status : null;
}

function statusOf(error: Fields): number | null {
    return (
        statusIn(error.status) ??
        statusIn(error.statusCode) ??
        statusIn(fieldsOf(error.response).status) ??
        statusIn(error.errorCode) ??
        statusIn(error.code)
    );
}

function reasonOfStatus(status: number | null): EventSourceFailureReason | null {
    if (status === null) return null;
    if (status === 401) return 'credential_rejected';
    if (status === 403) return 'permission_missing';
    if (status === 429) return 'rate_limited';
    if (status === 408 || status >= 500) return 'unreachable';
    return null;
}

function reasonOfZoomMessage(error: Fields): EventSourceFailureReason | null {
    const match = typeof error.message === 'string' ? ZOOM_MESSAGE.exec(error.message) : null;
    if (!match) return null;
    if (Number(match[2]) === ZOOM_MISSING_SCOPE) return 'permission_missing';
    return reasonOfStatus(Number(match[1]));
}

/** Anything that cannot be told is `failed`, never a guess that blames the person's key. */
export function eventSourceFailureReason(error: unknown): EventSourceFailureReason {
    let current: unknown = error;
    for (let depth = 0; depth <= MAX_CAUSES; depth += 1) {
        const fields = fieldsOf(current);
        const reason =
            reasonOfWords(wordsOf(fields)) ??
            reasonOfStatus(statusOf(fields)) ??
            reasonOfZoomMessage(fields);
        if (reason) return reason;
        // Slack keeps the error behind its own in `original`, Linear in `raw`.
        current = fields.cause ?? fields.original ?? fields.raw;
        if (!current) break;
    }
    return 'failed';
}
