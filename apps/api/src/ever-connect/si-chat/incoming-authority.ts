import type { CurrentAuthority } from './protected-results';
import {
    authority,
    denied,
    identifier,
    type ChatAuthority,
    type ChatMember,
    type DataType,
} from './result-policy';

/** Trusted server state. IDs alone cannot prove continuity through a leave and rejoin. */
export interface IncomingBinding extends ChatMember {
    memberId: string;
    link: string;
    everOrgId: string;
    tieEpoch: number;
    membershipEpoch: number;
    sendChoicesVersion: string;
}

type BindingRequest = [scope: Readonly<ChatMember>, signal?: AbortSignal];
type BoundedRequest = [scope: Readonly<ChatMember>, maxBytes: number, signal?: AbortSignal];

/** Only a byte-bounded request can read the raw incoming projection. */
type IncomingReader<Request extends BindingRequest | BoundedRequest> = (
    ...args: Request
) => Promise<typeof args extends BoundedRequest ? string : IncomingBinding | null>;

/** Forward a supplied sweep signal to the underlying reads. Cancellation
 * means the decision is unavailable, even if a late reply reports loss. */
export interface IncomingAuthoritySource {
    /** Resolve fresh membership, tie and committed send policy. Only confirmed loss returns null.
     * The host assigns durable, never reused epochs to each reinstatement. A cached settings
     * version or transient link lookup failure cannot establish continuity or withdrawal. */
    currentBinding: IncomingReader<BindingRequest>;

    /**
     * Independent, authenticated inbound retention decisions. Bound at the source before buffering.
     * Use compact JSON in binding() order followed by the five grants in decode() order.
     * Throw on uncertainty or partial data. A feed receipt, draft, pending approval or chat
     * response cannot supply this. Never construct the projection from client-supplied fields.
     */
    committedIncoming: IncomingReader<BoundedRequest>;
}

const limit = 1536;
const platformId = (id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id);

function field<T extends object, K extends keyof T>(source: T, key: K): T[K] {
    const property = Object.getOwnPropertyDescriptor(source, key);
    if (!property?.enumerable || !Object.hasOwn(property, 'value')) throw denied();
    return property.value as T[K];
}

function scope(value: ChatMember) {
    const tenantId = field(value, 'tenantId');
    const organizationId = field(value, 'organizationId');
    const userId = field(value, 'userId');
    if (!identifier(tenantId) || !identifier(organizationId) || !identifier(userId)) throw denied();
    return Object.freeze({ tenantId, organizationId, userId });
}

function binding(member: ChatMember, value: IncomingBinding) {
    const memberId = field(value, 'memberId');
    const link = field(value, 'link');
    const everOrgId = field(value, 'everOrgId');
    if (![memberId, link, everOrgId].every(platformId)) throw denied();
    const verified = authority(member, {
        ...scope(value),
        tieEpoch: field(value, 'tieEpoch'),
        membershipEpoch: field(value, 'membershipEpoch'),
        sendChoicesVersion: field(value, 'sendChoicesVersion'),
        grants: {},
    });
    return {
        ...member,
        memberId,
        link,
        everOrgId,
        tieEpoch: verified.tieEpoch,
        membershipEpoch: verified.membershipEpoch,
        sendChoicesVersion: verified.sendChoicesVersion,
    };
}

/** Internal snapshot only, never a request body. Each type needs a positive epoch or explicit
 * null for no retained access. Omission cannot authorize removal. Exact encoding excludes
 * duplicate fields, unknown decisions, different scopes and stale epochs before storage. */
function decode(expected: IncomingBinding, raw: string): ChatAuthority {
    if (typeof raw !== 'string' || raw.length > limit || Buffer.byteLength(raw) > limit)
        throw denied();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw denied();
    const input = field(parsed as { grants: Record<DataType, unknown> }, 'grants');
    const complete = {
        projects: field(input, 'projects'),
        tasks: field(input, 'tasks'),
        documents: field(input, 'documents'),
        messages: field(input, 'messages'),
        employees: field(input, 'employees'),
    } satisfies Record<DataType, unknown>;
    const grants: ChatAuthority['grants'] = {};
    for (const type of Object.keys(complete) as DataType[]) {
        const epoch = complete[type];
        if (epoch === null) continue;
        if (typeof epoch !== 'number') throw denied();
        grants[type] = epoch;
    }
    const accepted = authority(expected, { ...expected, grants });
    if (raw !== JSON.stringify({ ...expected, grants: complete })) throw denied();
    return accepted;
}

function checkCancellation(signal?: AbortSignal) {
    if (signal?.aborted) throw denied();
}

async function readIncoming(
    source: IncomingAuthoritySource,
    member: Readonly<ChatMember>,
    expected: IncomingBinding,
    signal?: AbortSignal,
): Promise<ChatAuthority | undefined> {
    checkCancellation(signal);
    try {
        const raw = signal
            ? await source.committedIncoming(member, limit, signal)
            : await source.committedIncoming(member, limit);
        checkCancellation(signal);
        return decode(expected, raw);
    } catch {
        checkCancellation(signal);
        // An unavailable or invalid projection cannot grant or revoke access.
        // Still check for independent confirmation that the binding ended.
        return undefined;
    }
}

/** No startup registration. ProtectedResults keeps only the used epochs and a permanent
 * withdrawal notice. A prior answer, event or successful read is never a cached permit. */
export function incomingAuthority(source: IncomingAuthoritySource) {
    return async (input: ChatMember, signal?: AbortSignal): ReturnType<CurrentAuthority> => {
        try {
            checkCancellation(signal);
            const member = scope(input);
            const current = () => {
                checkCancellation(signal);
                return signal
                    ? source.currentBinding(member, signal)
                    : source.currentBinding(member);
            };
            const first = await current();
            checkCancellation(signal);
            if (first === null) return null;
            const expected = binding(member, first);
            const accepted = await readIncoming(source, member, expected, signal);
            const last = await current();
            checkCancellation(signal);
            if (last === null) return null;
            if (accepted === undefined) throw denied();
            if (JSON.stringify(binding(member, last)) !== JSON.stringify(expected)) throw denied();
            checkCancellation(signal);
            return accepted;
        } catch {
            // Neither the host diagnostic nor the rejected projection may enter an API error.
            throw denied();
        }
    };
}
