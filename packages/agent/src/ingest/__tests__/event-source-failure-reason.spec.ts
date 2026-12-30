import { eventSourceFailureReason } from '../event-source-failure-reason';

function errorWith(fields: Record<string, unknown>, message = 'refused'): Error {
    return Object.assign(new Error(message), fields);
}

describe('eventSourceFailureReason', () => {
    it.each([
        ['Linear', errorWith({ type: 'AuthenticationError', status: 400 })],
        ['HubSpot', errorWith({ code: 401, body: { message: 'expired' } })],
        ['Pipedrive', { success: false, error: 'unauthorized access', errorCode: 401 }],
        ['Jira', errorWith({ response: 'Client must be authenticated', status: 401 })],
        ['Notion', errorWith({ code: 'unauthorized', status: 401 })],
        [
            'Slack',
            errorWith({
                code: 'slack_webapi_platform_error',
                data: { ok: false, error: 'token_revoked' },
            }),
        ],
        [
            'Google',
            errorWith({ status: 400, response: { status: 400, data: { error: 'invalid_grant' } } }),
        ],
        ['Bluesky', errorWith({ status: 400, error: 'ExpiredToken' })],
        ['Mastodon', errorWith({ statusCode: 401 })],
        ['Zoom', errorWith({}, '[401/124]: "Invalid access token."')],
        [
            'Zoom before it has a token',
            errorWith({
                cause: errorWith({ response: { status: 400, data: { error: 'invalid_client' } } }),
            }),
        ],
    ])('reads a refused key from the error of %s', (_service, error) => {
        expect(eventSourceFailureReason(error)).toBe('credential_rejected');
    });

    it.each([
        ['a 403', errorWith({ status: 403 })],
        ['a workspace not opened to it', errorWith({ data: { error: 'team_access_not_granted' } })],
        ['a rule of the workspace', errorWith({ data: { error: 'restricted_action' } })],
        ['a missing scope of Slack', errorWith({ data: { error: 'missing_scope' } })],
        ['a missing scope of Zoom', errorWith({}, '[400/4711]: "Does not contain scopes."')],
        ['a page Notion does not share', errorWith({ code: 'restricted_resource', status: 403 })],
    ])('reads a missing right from %s', (_name, error) => {
        expect(eventSourceFailureReason(error)).toBe('permission_missing');
    });

    it.each(['not_in_channel', 'channel_not_found'])(
        'reads from %s that the app is not in the channel, or that the channel is gone',
        (error) => {
            expect(eventSourceFailureReason(errorWith({ data: { error } }))).toBe('not_a_member');
        },
    );

    it.each([
        ['a 429', errorWith({ response: { status: 429 } })],
        ['Pipedrive', { success: false, error: 'request over limit', errorCode: 429 }],
        ['Slack', errorWith({ code: 'slack_webapi_rate_limited_error', retryAfter: 30 })],
        ['Google with a 403', errorWith({ code: 403, errors: [{ reason: 'rateLimitExceeded' }] })],
        [
            'Google with a 403 in its answer',
            errorWith({
                status: 403,
                response: {
                    status: 403,
                    data: { error: { errors: [{ reason: 'userRateLimitExceeded' }] } },
                },
            }),
        ],
    ])('reads a reached limit from %s', (_name, error) => {
        expect(eventSourceFailureReason(error)).toBe('rate_limited');
    });

    it.each([
        ['a 503', errorWith({ status: 503 })],
        ['a 408', errorWith({ statusCode: 408 })],
        ['a status written as a text', errorWith({ code: '502' })],
        ['an unknown host', errorWith({ code: 'ENOTFOUND' })],
        ['a failed fetch', errorWith({ cause: errorWith({ code: 'ECONNREFUSED' }) })],
        [
            'a request Slack never got',
            errorWith({ code: 'slack_webapi_request_error', original: errorWith({}) }),
        ],
        [
            'a request Linear never got',
            errorWith({
                type: 'Unknown',
                raw: errorWith({ cause: errorWith({ code: 'ECONNREFUSED' }) }),
            }),
        ],
        ['a timeout', errorWith({ name: 'TimeoutError' })],
        ['trouble at Slack', errorWith({ data: { error: 'internal_error' } })],
        ['worse trouble at Slack', errorWith({ data: { error: 'fatal_error' } })],
        ['a pause at Slack', errorWith({ data: { error: 'service_unavailable' } })],
    ])('reads a service that is not reachable from %s', (_name, error) => {
        expect(eventSourceFailureReason(error)).toBe('unreachable');
    });

    it.each([
        ['a request the service does not accept', errorWith({ status: 400 })],
        ['a missing page', errorWith({ status: 404 })],

        ['a text that only sounds like it', errorWith({}, 'unauthorized (401)')],
        ['an exit code', errorWith({ code: 1 })],
        ['no error at all', undefined],
        ['a text', 'refused'],
    ])('does not guess for %s', (_name, error) => {
        expect(eventSourceFailureReason(error)).toBe('failed');
    });

    it('ends with an error that names itself as its cause', () => {
        const error = errorWith({});
        Object.assign(error, { cause: error });

        expect(eventSourceFailureReason(error)).toBe('failed');
    });
});
