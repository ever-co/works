import type { DataSource } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { CreateEverSiChatResults1798510000000 } from '../../migrations/1798510000000-CreateEverSiChatResults';
import type {
    ChatAuthority,
    ChatMember,
    ChatMessage,
    DataType,
    ProtectedAnswer,
} from './result-policy';

export const one: ChatMessage = {
    tenantId: 'tenant',
    organizationId: 'org',
    userId: 'member',
    conversationId: 'conversation',
    messageId: 'answer',
};
export const two = { ...one, conversationId: 'another', messageId: 'second', userId: 'other' };
export const otherOrg = {
    ...one,
    organizationId: 'other-org',
    conversationId: 'outside',
    messageId: 'third',
};
export const otherTenant = {
    ...one,
    tenantId: 'other-tenant',
    conversationId: 'different',
    messageId: 'fourth',
};
export const mark = 'SYNTHETIC_PROTECTED_DATA';
export const key = (scope: ChatMember) =>
    JSON.stringify([scope.tenantId, scope.organizationId, scope.userId]);

export function signal() {
    let resolve!: () => void;
    const promise = new Promise<void>((complete) => {
        resolve = complete;
    });
    return { resolve, promise };
}

export function answer(type: DataType = 'tasks'): ProtectedAnswer {
    return {
        answer: mark,
        results: [
            {
                kind: 'evidence',
                requestId: 'request',
                dataTypes: [type],
                payload: mark + '-source',
            },
            {
                kind: 'artifact',
                requestId: 'request',
                dataTypes: ['documents'],
                payload: mark + '-table',
            },
        ],
    };
}

export async function insertMessage(
    db: DataSource,
    ref: ChatMessage,
    marker = DISPLAY_ONLY_CONTEXT,
) {
    await db.query(
        'INSERT INTO conversation_messages (id, conversationId, role, content, tenantId, organizationId) VALUES (?, ?, ?, ?, ?, ?)',
        [ref.messageId, ref.conversationId, 'assistant', marker, ref.tenantId, ref.organizationId],
    );
}

export async function seedResults(db: DataSource) {
    await db.query(
        'CREATE TABLE conversations (id varchar(64) PRIMARY KEY NOT NULL, userId text, organizationId text, tenantId text, kind text, agentId text, contextType text, contextId text)',
    );
    await db.query(
        "CREATE TABLE conversation_messages (id varchar(64) PRIMARY KEY NOT NULL, conversationId text, role text, content text, parts text, authorType text DEFAULT 'system', authorId text, mentions text, attachments text, status text DEFAULT 'sent', tenantId text, organizationId text, replyToMessageId text)",
    );
    await db.query(
        'CREATE TABLE conversation_participants (conversationId text, participantType text, participantId text, leftAt text)',
    );
    const grants = new Map<string, ChatAuthority>();
    for (const ref of [one, two, otherOrg, otherTenant]) {
        const { tenantId, organizationId, userId, conversationId } = ref;
        grants.set(key(ref), {
            tenantId,
            organizationId,
            userId,
            membershipEpoch: 1,
            tieEpoch: 1,
            sendChoicesVersion: 'first',
            grants: { documents: 1, tasks: 1 },
        });
        await db.query(
            'INSERT INTO conversations (id, userId, organizationId, tenantId, kind) VALUES (?, ?, ?, ?, ?)',
            [conversationId, userId, organizationId, tenantId, 'direct'],
        );
        await insertMessage(db, ref);
    }
    const runner = db.createQueryRunner();
    try {
        await new CreateEverSiChatResults1798510000000().up(runner);
    } finally {
        await runner.release();
    }
    return grants;
}
