import type { IncomingAuthoritySource, IncomingBinding } from './incoming-authority';
import { mark, one } from './protected-results.helper-spec';
import type { ChatMember } from './result-policy';

const member = { tenantId: one.tenantId, organizationId: one.organizationId, userId: one.userId };
const identity = (scope: ChatMember = member): IncomingBinding => ({
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    userId: scope.userId,
    memberId: 'membership',
    link: 'platform-link',
    everOrgId: 'platform-org',
    tieEpoch: 5,
    membershipEpoch: 8,
    sendChoicesVersion: 'saved',
});
const choices = { projects: null, tasks: 4, documents: 2, messages: null, employees: null };
const encoded = (fields: object = {}) =>
    JSON.stringify({ ...identity(), grants: choices, ...fields });
const source = (read: IncomingAuthoritySource['committedIncoming']): IncomingAuthoritySource => ({
    currentBinding: (scope) => Promise.resolve(identity(scope)),
    committedIncoming: read,
});
const unavailable = 'Protected answer unavailable';
const failedIncoming = [
    {
        fault: 'synchronous failure',
        read: () => {
            throw new Error(mark);
        },
    },
    { fault: 'rejected read', read: () => Promise.reject(new Error(mark)) },
    { fault: 'malformed response', read: () => Promise.resolve('{') },
    { fault: 'partial choices', read: () => Promise.resolve(encoded({ grants: { tasks: null } })) },
    {
        fault: 'stale version',
        read: () => Promise.resolve(encoded({ sendChoicesVersion: 'prior' })),
    },
    { fault: 'oversized response', read: () => Promise.resolve('x'.repeat(1537)) },
] satisfies { fault: string; read: IncomingAuthoritySource['committedIncoming'] }[];

function duringLookup(
    read: IncomingAuthoritySource['committedIncoming'],
    last: IncomingAuthoritySource['currentBinding'],
): IncomingAuthoritySource {
    let checking = false;
    return {
        currentBinding: (scope) => (checking ? last(scope) : Promise.resolve(identity(scope))),
        committedIncoming: (scope, limit) => {
            checking = true;
            return read(scope, limit);
        },
    };
}

function invalidProjections() {
    return [
        '',
        'null',
        '[1]',
        '{"grants":{}}',
        encoded({ userId: 'other' }),
        encoded({ tenantId: 'other' }),
        encoded({ organizationId: 'other' }),
        encoded({ memberId: 'other' }),
        encoded({ link: 'other' }),
        encoded({ everOrgId: 'other' }),
        encoded({ tieEpoch: 6 }),
        encoded({ membershipEpoch: 9 }),
        encoded({ sendChoicesVersion: 'draft' }),
        encoded({ grants: { tasks: 4 } }),
        encoded({ grants: { ...choices, other: 1 } }),
        encoded({ grants: { ...choices, tasks: 'held' } }),
        encoded({ grants: { ...choices, tasks: false } }),
        encoded({ grants: { ...choices, tasks: 0 } }),
        encoded({ grants: { ...choices, tasks: 1.5 } }),
        encoded({ grants: { ...choices, tasks: Number.MAX_SAFE_INTEGER + 1 } }),
        encoded({ draft: true }),
        encoded().replace('"tasks":4', '"tasks":null,"tasks":4'),
        JSON.stringify({ workId: 'outbound', itemSlug: 'public', roles: ['member'] }),
        JSON.stringify({
            answer: 'synthetic',
            evidence: [{ recordId: 'entry', source: 'tasks', observedAt: 1 }],
        }),
    ];
}

export {
    choices,
    duringLookup,
    encoded,
    failedIncoming,
    identity,
    invalidProjections,
    member,
    source,
    unavailable,
};
