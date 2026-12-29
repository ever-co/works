const TYPES = ['projects', 'tasks', 'documents', 'messages', 'employees'] as const;
const KINDS = ['evidence', 'artifact', 'decision', 'activity'] as const;
export type DataType = (typeof TYPES)[number];
export type Removal = DataType | 'access';

export interface ChatMember {
    tenantId: string;
    organizationId: string;
    userId: string;
}

export interface ChatMessage extends ChatMember {
    conversationId: string;
    messageId: string;
}

/** Epochs are assigned by the authority. Rejoining or restoring a grant requires a new epoch. */
export interface ChatAuthority extends ChatMember {
    tieEpoch: number;
    membershipEpoch: number;
    sendChoicesVersion: string;
    grants: Partial<Record<DataType, number>>;
}

export interface ProtectedAnswer {
    answer: string;
    results: {
        requestId: string;
        kind: (typeof KINDS)[number];
        dataTypes: DataType[];
        payload: string;
    }[];
}

export function identifier(value: unknown): value is string {
    return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

export function validMessage(value: ChatMessage) {
    return [
        value.tenantId,
        value.organizationId,
        value.userId,
        value.conversationId,
        value.messageId,
    ].every(identifier);
}

export const denied = () => new Error('Protected answer unavailable');

function epoch(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Missing, hidden or computed values are not an authoritative snapshot. */
function field(input: object, key: string): unknown {
    const property = Object.getOwnPropertyDescriptor(input, key);
    if (!property?.enumerable || !Object.hasOwn(property, 'value')) throw denied();
    return property.value;
}

function grantEpochs(input: unknown) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) throw denied();
    const prototype = Object.getPrototypeOf(input);
    // A structured clone can have another realm's Object.prototype.
    if (
        prototype !== null &&
        (Object.getPrototypeOf(prototype) !== null || TYPES.some((type) => type in prototype))
    )
        throw denied();
    const grants: ChatAuthority['grants'] = {};
    for (const key of Reflect.ownKeys(input)) {
        const type = TYPES.find((name) => name === key);
        if (!type) throw denied();
        const grant = field(input, type);
        if (!epoch(grant)) throw denied();
        grants[type] = grant;
    }
    return grants;
}

function requireSameMember(member: ChatMember, value: object): void {
    if (
        field(value, 'tenantId') !== member.tenantId ||
        field(value, 'organizationId') !== member.organizationId ||
        field(value, 'userId') !== member.userId
    )
        throw denied();
}

export function authority(member: ChatMember, value: unknown): ChatAuthority {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw denied();
    const tieEpoch = field(value, 'tieEpoch');
    const membershipEpoch = field(value, 'membershipEpoch');
    const sendChoicesVersion = field(value, 'sendChoicesVersion');
    requireSameMember(member, value);
    if (
        !epoch(tieEpoch) ||
        !epoch(membershipEpoch) ||
        !identifier(sendChoicesVersion) ||
        sendChoicesVersion.length > 40
    )
        throw denied();
    return {
        tenantId: member.tenantId,
        organizationId: member.organizationId,
        userId: member.userId,
        tieEpoch,
        membershipEpoch,
        sendChoicesVersion,
        grants: grantEpochs(field(value, 'grants')),
    };
}

export function removalReason(
    used: ChatAuthority,
    live: ChatAuthority | null,
): Removal | undefined {
    if (!live || used.tieEpoch !== live.tieEpoch || used.membershipEpoch !== live.membershipEpoch)
        return 'access';
    return TYPES.find(
        (type) => used.grants[type] !== undefined && used.grants[type] !== live.grants[type],
    );
}

export function removalNotice(value: string): Removal {
    return TYPES.find((type) => type === value) ?? 'access';
}

function text(value: unknown): string {
    if (typeof value !== 'string' || !value.trim() || value.length > 32000) throw denied();
    return value;
}

/** Copy only declared evidence fields and retain epochs only for the types this answer used. */
export function project(allowed: ChatAuthority, input: ProtectedAnswer) {
    if (!Array.isArray(input?.results) || !input.results.length || input.results.length > 32)
        throw denied();
    const grants: ChatAuthority['grants'] = {};
    const results = Array.from(input.results, (row) => {
        if (
            !identifier(row?.requestId) ||
            !KINDS.includes(row.kind) ||
            !Array.isArray(row.dataTypes) ||
            !row.dataTypes.length ||
            row.dataTypes.length > TYPES.length
        )
            throw denied();
        const dataTypes = Array.from(row.dataTypes);
        if (new Set(dataTypes).size !== dataTypes.length) throw denied();
        for (const type of dataTypes) {
            if (!TYPES.includes(type) || !allowed.grants[type]) throw denied();
            grants[type] = allowed.grants[type];
        }
        return { requestId: row.requestId, kind: row.kind, dataTypes, payload: text(row.payload) };
    });
    const answer: ProtectedAnswer = { answer: text(input.answer), results };
    return { answer, used: { ...allowed, grants } };
}
